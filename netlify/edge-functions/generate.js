// Meal plan generator — Netlify Edge Function (Deno)
// Security: the prompt is built HERE from validated form inputs. The browser can no
// longer send arbitrary prompts, pick the model, or raise max_tokens.

const ALLOWED_ORIGINS = [
  /^https:\/\/meals\.apurvchaturvedi\.me$/,
  /^https:\/\/(www\.)?apurvchaturvedi\.me$/,
  /^https:\/\/([a-z0-9-]+--)?mealplanner-ai\.netlify\.app$/, // site + deploy previews
  /^http:\/\/localhost(:\d+)?$/,
  /^http:\/\/127\.0\.0\.1(:\d+)?$/,
];

const GENDERS   = ['male', 'female', 'other'];
const GOALS     = { maintain: 'maintain weight', lose: 'lose weight (calorie deficit)', gain: 'build muscle (calorie surplus)' };
const DIETS     = { vegetarian: 'vegetarian', vegan: 'vegan', nonveg: 'non-vegetarian' };
const EXCLUSIONS = ['beef', 'pork', 'lamb', 'shellfish', 'fish', 'turkey'];
const ALLERGIES  = ['nuts', 'dairy', 'gluten', 'eggs', 'soy'];
const CUISINES   = ['Indian', 'Italian', 'Mexican', 'Mediterranean', 'Japanese', 'American',
                    'Thai', 'Chinese', 'Middle Eastern', 'Korean', 'Greek', 'French'];

// Best-effort rate limit (per edge isolate — not global, but stops casual abuse).
// The real cost ceiling is the monthly spend limit in the Anthropic console.
const RATE_LIMIT = 5;                 // plans
const RATE_WINDOW_MS = 60 * 60 * 1000; // per hour, per IP
const hits = new Map();

function rateLimited(ip) {
  const now = Date.now();
  const recent = (hits.get(ip) || []).filter(t => now - t < RATE_WINDOW_MS);
  if (recent.length >= RATE_LIMIT) { hits.set(ip, recent); return true; }
  recent.push(now);
  hits.set(ip, recent);
  if (hits.size > 5000) hits.clear();
  return false;
}

const json = (status, message, extra = {}) =>
  new Response(JSON.stringify({ error: { message } }), {
    status, headers: { 'content-type': 'application/json', ...extra }
  });

const int = (v, min, max) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n >= min && n <= max ? n : null;
};
const subset = (arr, allowed) =>
  Array.isArray(arr) && arr.length <= allowed.length && arr.every(x => allowed.includes(x)) ? [...new Set(arr)] : null;

function validate(p) {
  if (!p || typeof p !== 'object') return null;
  const out = {
    age:      int(p.age, 18, 100),
    gender:   GENDERS.includes(p.gender) ? p.gender : null,
    bmr:      int(p.bmr, 400, 5000),
    tdee:     int(p.tdee, 450, 9000),
    target:   int(p.target, 300, 9500),
    goal:     GOALS[p.goal] ? p.goal : null,
    diet:     DIETS[p.diet] ? p.diet : null,
    excl:     subset(p.excl || [], EXCLUSIONS),
    allergy:  subset(p.allergy || [], ALLERGIES),
    cuisines: subset(p.cuisines, CUISINES),
  };
  if (Object.values(out).some(v => v === null)) return null;
  if (out.cuisines.length < 1 || out.cuisines.length > 3) return null;
  // Safety floor, matching the page: never plan below 1,500 kcal (male) / 1,200 kcal (female, other)
  out.target = Math.max(out.target, out.gender === 'male' ? 1500 : 1200);
  return out;
}

function buildPrompt(p) {
  const exclStr  = p.excl.length    ? `Exclude meats: ${p.excl.join(', ')}.` : '';
  const allerStr = p.allergy.length ? `Allergies/intolerances: ${p.allergy.join(', ')}.` : '';
  return `Create a personalized 7-day meal plan for an adult with the following profile:
- Age: ${p.age}, Gender: ${p.gender}
- BMR: ${p.bmr} kcal/day, TDEE: ${p.tdee} kcal/day
- Daily calorie target: ${p.target} kcal (goal: ${GOALS[p.goal]})
- Diet: ${DIETS[p.diet]}
${exclStr}
${allerStr}
- Favorite cuisines: ${p.cuisines.join(', ')}

Requirements:
- Total daily calories per day should be close to ${p.target}
- High protein: at least ${Math.round(p.target * 0.30 / 4)}g protein per day (30 % of calories)
- All meals easy to prepare (under 30 minutes)
- 4 meals per day: breakfast, lunch, dinner, snack
- Rotate between the preferred cuisine(s) throughout the week
- Practical, accessible ingredients

Return ONLY a valid JSON object with NO markdown fences, no extra text. Use this exact structure:
{
  "weekPlan": [
    {
      "day": "Monday",
      "totalCalories": 2000,
      "totalProtein": 150,
      "totalCarbs": 200,
      "totalFat": 60,
      "meals": {
        "breakfast": {
          "name": "Masala Omelette",
          "emoji": "🍳",
          "calories": 380,
          "protein": 28,
          "carbs": 10,
          "fat": 20,
          "prepTime": "10 mins",
          "ingredients": ["3 large eggs", "1 small onion, diced", "1 green chilli, sliced", "fresh coriander", "salt and pepper", "1 tsp oil"],
          "instructions": ["Beat eggs with salt and pepper.", "Heat oil in a pan over medium heat.", "Add onion and chilli, sauté 2 mins.", "Pour in eggs and cook until set, about 3 mins.", "Top with coriander and fold."]
        },
        "lunch": { "name":"...", "emoji":"🍱", "calories":550, "protein":45, "carbs":60, "fat":18, "prepTime":"20 mins", "ingredients":[], "instructions":[] },
        "dinner": { "name":"...", "emoji":"🍽️", "calories":650, "protein":50, "carbs":70, "fat":22, "prepTime":"25 mins", "ingredients":[], "instructions":[] },
        "snack":  { "name":"...", "emoji":"🍎", "calories":200, "protein":15, "carbs":25, "fat":5,  "prepTime":"5 mins",  "ingredients":[], "instructions":[] }
      }
    }
  ]
}
Fill all 7 days (Monday–Sunday) with complete, varied meals.`;
}

export default async (request, context) => {
  if (request.method !== 'POST') return json(405, 'Method not allowed');

  const origin = request.headers.get('origin') || '';
  if (!ALLOWED_ORIGINS.some(re => re.test(origin))) return json(403, 'Forbidden');

  const ip = context?.ip || request.headers.get('x-nf-client-connection-ip') || 'unknown';
  if (rateLimited(ip)) {
    return json(429, "You've generated a few plans already — please try again in an hour.", { 'retry-after': '3600' });
  }

  const raw = await request.text();
  if (raw.length > 4000) return json(413, 'Request too large');

  let body;
  try { body = JSON.parse(raw); } catch { return json(400, 'Invalid request'); }
  const profile = validate(body.profile);
  if (!profile) return json(400, 'Invalid profile — please go back and check your answers.');

  const upstream = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': Deno.env.get('ANTHROPIC_API_KEY'),
      'anthropic-version': '2023-06-01'
    },
    body: JSON.stringify({
      model: 'claude-haiku-4-5',
      max_tokens: 8192,
      messages: [{ role: 'user', content: buildPrompt(profile) }],
      stream: true
    })
  });

  if (!upstream.ok) {
    const err = await upstream.json().catch(() => ({}));
    console.error('Anthropic error', upstream.status, err?.error?.message);
    return json(502, 'The meal planner is busy right now — please try again in a minute.');
  }

  // Extract text deltas from Anthropic SSE and stream plain text to client
  const { readable, writable } = new TransformStream();
  const writer = writable.getWriter();
  const encoder = new TextEncoder();

  (async () => {
    const reader = upstream.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop();
        for (const line of lines) {
          if (!line.startsWith('data: ')) continue;
          const data = line.slice(6).trim();
          if (data === '[DONE]') continue;
          try {
            const evt = JSON.parse(data);
            if (evt.type === 'content_block_delta' && evt.delta?.type === 'text_delta') {
              await writer.write(encoder.encode(evt.delta.text));
            }
          } catch {}
        }
      }
      await writer.close();
    } catch (err) {
      await writer.abort(err);
    }
  })();

  return new Response(readable, {
    headers: { 'content-type': 'text/plain; charset=utf-8' }
  });
};

export const config = { path: '/.netlify/functions/generate' };
