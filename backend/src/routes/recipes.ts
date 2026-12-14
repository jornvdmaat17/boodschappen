import { Router } from 'express';
import { query, pool } from '../db.js';
import { config } from '../config.js';

export const recipesRouter = Router();

recipesRouter.get('/', async (_req, res) => {
  const { rows } = await query(
    `SELECT r.*, COALESCE(json_agg(
       json_build_object('id', p.id, 'name', p.name, 'category_id', p.category_id,
                         'quantity', ri.quantity, 'optional', ri.optional))
       FILTER (WHERE p.id IS NOT NULL), '[]') AS products
     FROM recipes r
     LEFT JOIN recipe_items ri ON ri.recipe_id = r.id
     LEFT JOIN products p ON p.id = ri.product_id
     GROUP BY r.id ORDER BY r.name`
  );
  res.json(rows);
});

type RecipeItemInput = { product_id: number; quantity?: number; optional?: boolean };

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0 Safari/537.36';

function isAllowedUrl(u: URL): boolean {
  if (!['http:', 'https:'].includes(u.protocol)) return false;
  const h = u.hostname;
  if (!h.includes('.') || h === 'localhost') return false;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(h) || h.includes(':')) return false;
  if (h.endsWith('.local') || h.endsWith('.internal')) return false;
  return true;
}

function findRecipeNode(html: string): any | null {
  const blocks = [...html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)];
  for (const m of blocks) {
    try {
      const data = JSON.parse(m[1]);
      const nodes = Array.isArray(data) ? data : data['@graph'] ? data['@graph'] : [data];
      for (const n of nodes) {
        const t = n?.['@type'];
        if (t === 'Recipe' || (Array.isArray(t) && t.includes('Recipe'))) return n;
      }
    } catch {
      // ignore malformed blocks
    }
  }
  return null;
}

class AiError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

const JSON_FORMAT_RULES = `Antwoord UITSLUITEND met geldige JSON, zonder uitleg of markdown, in dit formaat:
{"name": "korte naam van het gerecht", "description": "2-4 zinnen: wat is het gerecht en hoe maak je het in grote lijnen", "ingredients": ["ingrediënt", "ingrediënt", ...]}
Regels voor ingredients: korte generieke Nederlandse namen zonder hoeveelheden (dus "rode ui", niet "2 rode uien").`;

async function productNameList(): Promise<string> {
  const { rows } = await query('SELECT name FROM products ORDER BY name');
  return rows.map((r) => r.name).join(', ');
}

// Calls Cloudflare Workers AI and returns the {name, ingredients} JSON it produced.
async function askWorkersAi(
  system: string,
  user: string
): Promise<{ name: string; description: string; ingredients: string[] }> {
  if (!config.cfAccountId || !config.cfAiToken) {
    throw new AiError(
      'AI is niet geconfigureerd. Zet CLOUDFLARE_ACCOUNT_ID en CLOUDFLARE_AI_TOKEN in .env en herstart.',
      422
    );
  }
  let aiResponse: Response;
  try {
    aiResponse = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${config.cfAccountId}/ai/run/${config.cfAiModel}`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${config.cfAiToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: user },
          ],
          max_tokens: 512,
        }),
        signal: AbortSignal.timeout(30_000),
      }
    );
  } catch {
    throw new AiError('Kon Cloudflare AI niet bereiken', 502);
  }

  const data: any = await aiResponse.json().catch(() => null);
  if (!aiResponse.ok || !data?.success) {
    const detail = data?.errors?.[0]?.message || `status ${aiResponse.status}`;
    throw new AiError(`Cloudflare AI fout: ${detail}`, 422);
  }

  // Depending on the model, `response` is either a string or an already-parsed object.
  const raw = data.result?.response;
  let parsed: any = null;
  if (raw && typeof raw === 'object') {
    parsed = raw;
  } else if (typeof raw === 'string') {
    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    try {
      parsed = jsonMatch ? JSON.parse(jsonMatch[0]) : null;
    } catch {
      parsed = null;
    }
  }
  if (!parsed?.name || !Array.isArray(parsed.ingredients)) {
    throw new AiError('AI gaf geen bruikbaar recept terug, probeer opnieuw', 422);
  }
  return {
    name: String(parsed.name).slice(0, 200),
    description: String(parsed.description || '').slice(0, 2000),
    ingredients: parsed.ingredients.map((s: unknown) => String(s).trim()).filter(Boolean).slice(0, 30),
  };
}

// Generates a recipe with Cloudflare Workers AI, steered towards the household's
// existing product names so the ingredient matching lands automatically.
// How often and how recently each recipe was planned on a weekly list, used to
// suggest something we haven't eaten in a while. "times" counts the last 12 weeks.
recipesRouter.get('/stats', async (_req, res) => {
  const { rows } = await query(
    `SELECT r.id AS recipe_id,
       COUNT(mpd.recipe_id) FILTER (WHERE sl.shopping_date >= CURRENT_DATE - 84)::int AS times,
       MAX(sl.shopping_date) AS last_planned
     FROM recipes r
     LEFT JOIN meal_plan_days mpd ON mpd.recipe_id = r.id
     LEFT JOIN weekly_meal_plans wmp ON wmp.id = mpd.meal_plan_id
     LEFT JOIN shopping_lists sl ON sl.id = wmp.shopping_list_id
     GROUP BY r.id`
  );
  res.json(rows);
});

recipesRouter.post('/generate', async (req, res) => {
  const { prompt, avoid } = req.body || {};
  // avoid entries: recipe names (string) or {name, products: string[]}
  const avoidEntries = (Array.isArray(avoid) ? avoid : [])
    .map((entry: any) => {
      if (typeof entry === 'string') return { name: entry.trim(), products: [] as string[] };
      const name = String(entry?.name ?? '').trim();
      const products = (Array.isArray(entry?.products) ? entry.products : [])
        .map((p: unknown) => String(p).trim())
        .filter(Boolean)
        .slice(0, 20);
      return { name, products };
    })
    .filter((e: { name: string }) => e.name)
    .slice(0, 14);
  const avoidRule =
    avoidEntries.length > 0
      ? `\nDeze week staat al op het menu:\n${avoidEntries
          .map((e: { name: string; products: string[] }) =>
            e.products.length > 0 ? `- ${e.name} (met: ${e.products.join(', ')})` : `- ${e.name}`
          )
          .join('\n')}
Bedenk iets dat hier duidelijk van verschilt: andere keuken en vooral andere hoofdingrediënten dan hierboven.`
      : '';
  const system = `Je bent een Nederlandse thuiskok. Bedenk één avondmaaltijd-recept dat past bij de wens van de gebruiker (voor 2 personen).${avoidRule}
${JSON_FORMAT_RULES}
Gebruik waar mogelijk exact deze bestaande productnamen: ${await productNameList()}`;
  const userPrompt = String(prompt || '').trim() || 'Verras ons met een lekkere avondmaaltijd.';
  try {
    res.json(await askWorkersAi(system, userPrompt.slice(0, 500)));
  } catch (err) {
    if (err instanceof AiError) return res.status(err.status).json({ error: err.message });
    throw err;
  }
});

// Extracts a recipe from pasted free text (e.g. an Instagram caption) with Workers AI.
recipesRouter.post('/parse-text', async (req, res) => {
  const { text } = req.body || {};
  if (!text?.trim()) return res.status(400).json({ error: 'text required' });
  const system = `Je krijgt vrije tekst (bijvoorbeeld een Instagram-caption) waarin een recept staat, in willekeurige taal.
Haal de naam van het gerecht en de ingrediënten eruit. Vertaal ingrediënten naar het Nederlands.
Negeer hoeveelheden, kookinstructies, hashtags en promopraat. Water, peper en zout zijn geen ingrediënten.
${JSON_FORMAT_RULES}
Gebruik waar mogelijk exact deze bestaande productnamen: ${await productNameList()}`;
  try {
    res.json(await askWorkersAi(system, String(text).slice(0, 4000)));
  } catch (err) {
    if (err instanceof AiError) return res.status(err.status).json({ error: err.message });
    throw err;
  }
});

// Fetches a recipe page and extracts name + ingredients from its schema.org data.
recipesRouter.post('/import-url', async (req, res) => {
  const { url } = req.body || {};
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return res.status(400).json({ error: 'Ongeldige URL' });
  }
  if (!isAllowedUrl(parsed)) return res.status(400).json({ error: 'Deze URL is niet toegestaan' });

  let response: Response;
  try {
    response = await fetch(parsed.href, {
      headers: {
        'User-Agent': BROWSER_UA,
        Accept: 'text/html,application/xhtml+xml',
        'Accept-Language': 'nl-NL,nl;q=0.9,en;q=0.8',
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    return res.status(502).json({ error: 'Kon de pagina niet ophalen' });
  }
  if (response.status === 403) {
    return res.status(422).json({
      error: 'Deze website blokkeert automatisch ophalen (o.a. ah.nl). Probeer een andere receptensite.',
    });
  }
  if (!response.ok) return res.status(422).json({ error: `Pagina gaf status ${response.status}` });

  const html = (await response.text()).slice(0, 3_000_000);
  const recipe = findRecipeNode(html);
  if (!recipe) {
    return res.status(422).json({ error: 'Geen recept gevonden op deze pagina' });
  }
  const ingredients = (recipe.recipeIngredient || []).map((s: unknown) => String(s).trim()).filter(Boolean);
  res.json({
    name: String(recipe.name || '').trim() || 'Recept',
    description: String(recipe.description || '').trim().slice(0, 2000),
    source_url: parsed.href,
    ingredients,
  });
});

function normalizeItems(body: any): RecipeItemInput[] {
  if (Array.isArray(body?.items)) return body.items;
  if (Array.isArray(body?.product_ids)) return body.product_ids.map((id: number) => ({ product_id: id }));
  return [];
}

recipesRouter.post('/', async (req, res) => {
  const { name, source_url, description } = req.body || {};
  if (!name?.trim()) return res.status(400).json({ error: 'Name required' });
  const items = normalizeItems(req.body);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      'INSERT INTO recipes (name, source_url, description) VALUES ($1, $2, $3) RETURNING *',
      [name.trim(), source_url || null, description?.trim() || null]
    );
    const recipe = rows[0];
    for (const item of items) {
      await client.query(
        'INSERT INTO recipe_items (recipe_id, product_id, quantity, optional) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING',
        [recipe.id, item.product_id, Math.max(1, item.quantity ?? 1), !!item.optional]
      );
    }
    await client.query('COMMIT');
    res.status(201).json(recipe);
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
});

recipesRouter.put('/:id', async (req, res) => {
  const { name, source_url } = req.body || {};
  const hasItems = Array.isArray(req.body?.items) || Array.isArray(req.body?.product_ids);
  const items = normalizeItems(req.body);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    if (name?.trim()) {
      await client.query('UPDATE recipes SET name = $1 WHERE id = $2', [name.trim(), req.params.id]);
    }
    if (source_url !== undefined) {
      await client.query('UPDATE recipes SET source_url = $1 WHERE id = $2', [
        source_url?.trim() || null,
        req.params.id,
      ]);
    }
    if (req.body?.description !== undefined) {
      await client.query('UPDATE recipes SET description = $1 WHERE id = $2', [
        req.body.description?.trim() || null,
        req.params.id,
      ]);
    }
    if (hasItems) {
      await client.query('DELETE FROM recipe_items WHERE recipe_id = $1', [req.params.id]);
      for (const item of items) {
        await client.query(
          'INSERT INTO recipe_items (recipe_id, product_id, quantity, optional) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING',
          [req.params.id, item.product_id, Math.max(1, item.quantity ?? 1), !!item.optional]
        );
      }
    }
    await client.query('COMMIT');
    res.json({ ok: true });
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
});

recipesRouter.delete('/:id', async (req, res) => {
  await query('DELETE FROM recipes WHERE id = $1', [req.params.id]);
  res.status(204).end();
});
