// 머니플로우 — 일정표 사진 읽기 Worker (Cloudflare Workers)
// 역할: 앱이 보낸 일정표 사진을 Claude(비전)로 읽어 공정/일정 목록(JSON)으로 돌려준다.
// 보안: ① API 키는 Worker 비밀값(ANTHROPIC_API_KEY)에만 둔다(앱 코드·채팅에 절대 넣지 않음)
//       ② 머니플로우에 로그인한 사람(Firebase ID 토큰)만 호출 가능 — 남이 호출해 요금이 나가는 것을 막는다
// 배포: README의 "일정표 AI Worker 배포" 참고. 환경변수: ANTHROPIC_API_KEY(비밀), MODEL(선택)

const PROJECT_ID = 'design-for-money-flow';
const ALLOWED_ORIGINS = ['https://lnk111.github.io'];
const JWK_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
const DEFAULT_MODEL = 'claude-sonnet-5-5';
const MAX_BODY = 6 * 1024 * 1024;

function cors(origin) {
  const ok = ALLOWED_ORIGINS.includes(origin);
  return {
    'Access-Control-Allow-Origin': ok ? origin : ALLOWED_ORIGINS[0],
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  };
}
const json = (obj, status, origin) =>
  new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json', ...cors(origin) } });

const b64urlToBytes = s => {
  s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '=';
  const bin = atob(s); const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};
const b64urlToJson = s => JSON.parse(new TextDecoder().decode(b64urlToBytes(s)));

// Firebase 로그인 토큰 검증 (RS256, Google 공개키)
async function verifyFirebaseToken(token) {
  const parts = (token || '').split('.');
  if (parts.length !== 3) throw new Error('bad token');
  const header = b64urlToJson(parts[0]);
  const payload = b64urlToJson(parts[1]);
  const now = Math.floor(Date.now() / 1000);
  if (header.alg !== 'RS256') throw new Error('bad alg');
  if (payload.aud !== PROJECT_ID || payload.iss !== 'https://securetoken.google.com/' + PROJECT_ID) throw new Error('bad aud/iss');
  if (!payload.sub || payload.exp < now || payload.iat > now + 300) throw new Error('expired');
  const jwks = await (await fetch(JWK_URL, { cf: { cacheTtl: 3600, cacheEverything: true } })).json();
  const jwk = (jwks.keys || []).find(k => k.kid === header.kid);
  if (!jwk) throw new Error('no key');
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64urlToBytes(parts[2]), new TextEncoder().encode(parts[0] + '.' + parts[1]));
  if (!ok) throw new Error('bad signature');
  return payload;
}

const TOOL = {
  name: 'save_schedule',
  description: '일정표 사진에서 읽은 공정과 일정을 기록한다.',
  input_schema: {
    type: 'object',
    properties: {
      siteName: { type: 'string', description: '일정표 제목·상단에 적힌 현장명(아파트명, 동·호수, 평형 등을 적힌 그대로). 보이지 않으면 빈 문자열' },
      items: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            kind: { type: 'string', enum: ['phase', 'event'], description: 'phase=공사 공정(철거·목공·타일·도배 등), event=미팅·실측·쇼룸 방문·입주일 같은 일정' },
            name: { type: 'string', description: '공정명 또는 일정 이름. 공정은 제공된 표준 공정명과 같은 것이면 그 이름으로 통일' },
            start: { type: 'string', description: '시작일 YYYY-MM-DD. 모르면 빈 문자열' },
            end: { type: 'string', description: '종료일 YYYY-MM-DD. 하루짜리거나 모르면 빈 문자열' },
            note: { type: 'string', description: '사진에 적힌 부가 메모. 없으면 빈 문자열' },
            uncertain: { type: 'boolean', description: '글씨가 흐리거나 날짜가 애매해 확신이 없으면 true' },
          },
          required: ['kind', 'name', 'start', 'end', 'note', 'uncertain'],
        },
      },
      comment: { type: 'string', description: '사진에서 읽기 어려웠던 점이나 사용자가 확인해야 할 점 (없으면 빈 문자열)' },
    },
    required: ['siteName', 'items', 'comment'],
  },
};

async function readSchedule(env, { image, mediaType, today, phaseNames }) {
  const prompt =
    `이 사진은 아파트 인테리어 현장의 공사 일정표입니다. 일정표에 적힌 현장명과 공정·일정을 빠짐없이 읽어 save_schedule 도구로 기록하세요.\n` +
    `- 현장명은 사진에 적힌 그대로 siteName에 넣으세요. 없으면 빈 문자열(추측 금지).\n` +
    `- 오늘 날짜는 ${today} 입니다. 연도가 적혀 있지 않으면 오늘과 가장 가까운 앞으로의 날짜로 추정하세요.\n` +
    `- 날짜는 반드시 YYYY-MM-DD. 월/일만 있으면 연도를 채우고, 기간(예: 12/20~12/22)은 start와 end로 나눕니다.\n` +
    `- 공정(철거·전기·목공·타일·도배·마루·가구 등 공사 작업)은 kind=phase, 미팅·실측·쇼룸 방문·계약·입주·청소 점검 같은 일정은 kind=event.\n` +
    `- 공정명이 아래 표준 공정명과 같은 작업이면 표준 이름으로 통일하세요: ${phaseNames.join(', ')}\n` +
    `- 사진에 없는 내용을 지어내지 마세요. 읽기 어렵거나 애매하면 uncertain=true 로 표시하세요.\n` +
    `- 표가 달력 형태(칸마다 날짜)라면 각 칸의 날짜와 작업을 정확히 대응시키고, 같은 작업이 연속된 날에 이어지면 하나의 기간으로 합치세요.`;
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({
      model: env.MODEL || DEFAULT_MODEL,
      max_tokens: 4000,
      tools: [TOOL],
      tool_choice: { type: 'tool', name: 'save_schedule' },
      messages: [{ role: 'user', content: [
        { type: 'image', source: { type: 'base64', media_type: mediaType, data: image } },
        { type: 'text', text: prompt },
      ] }],
    }),
  });
  if (!res.ok) {
    let t = '';
    try { const j = await res.json(); t = (j.error && (j.error.type + ': ' + j.error.message)) || ''; } catch (e) {}
    const err = new Error('AI ' + res.status); err.detail = ('AI ' + res.status + ' ' + t).slice(0, 200); throw err;
  }
  const data = await res.json();
  const block = (data.content || []).find(b => b.type === 'tool_use');
  if (!block) throw new Error('no result');
  return block.input;
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(origin) });
    if (request.method !== 'POST') return json({ error: 'method' }, 405, origin);
    if (!ALLOWED_ORIGINS.includes(origin)) return json({ error: 'origin' }, 403, origin);
    if (!env.ANTHROPIC_API_KEY) return json({ error: 'server-not-configured' }, 500, origin);
    try {
      await verifyFirebaseToken((request.headers.get('Authorization') || '').replace(/^Bearer /, ''));
    } catch (e) { return json({ error: 'unauthorized' }, 401, origin); }
    const len = Number(request.headers.get('Content-Length') || 0);
    if (len > MAX_BODY) return json({ error: 'too-large' }, 413, origin);
    let body;
    try { body = await request.json(); } catch (e) { return json({ error: 'bad-json' }, 400, origin); }
    const okTypes = ['image/jpeg', 'image/png', 'image/webp'];
    if (!body.image || !okTypes.includes(body.mediaType) || body.image.length > MAX_BODY) return json({ error: 'bad-image' }, 400, origin);
    try {
      const out = await readSchedule(env, {
        image: body.image, mediaType: body.mediaType,
        today: /^\d{4}-\d{2}-\d{2}$/.test(body.today || '') ? body.today : new Date().toISOString().slice(0, 10),
        phaseNames: Array.isArray(body.phaseNames) ? body.phaseNames.slice(0, 60).map(s => String(s).slice(0, 30)) : [],
      });
      return json(out, 200, origin);
    } catch (e) {
      return json({ error: 'read-failed', detail: String((e && e.detail) || (e && e.message) || '').slice(0, 200) }, 502, origin);
    }
  },
};
