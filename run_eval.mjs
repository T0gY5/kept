
import fs from "node:fs";
import path from "node:path";

const FUNCTION_URL = "https://ggxhblvlwfvypovbetim.supabase.co/functions/v1/tag-photo";
const SUPABASE_ANON_KEY = "sb_publishable_CW-D-55qb92oc_Cv6kbWEw_lmDA568M";
const PHOTOS_DIR = "./eval_photos";
const DATASET_PATH = "./eval_dataset.json";
const OUTPUT_PATH = "./eval_results.json";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const dataset = JSON.parse(fs.readFileSync(DATASET_PATH, "utf8"));
const results = [];

for (const item of dataset) {
  const filePath = path.join(PHOTOS_DIR, item.file);
  const base64 = fs.readFileSync(filePath).toString("base64");

  const startedAt = Date.now();
  let responseJson = null;
  let httpStatus = 0;
  let errorText = null;

  try {
    const res = await fetch(FUNCTION_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
        apikey: SUPABASE_ANON_KEY,
      },
      body: JSON.stringify({ imageBase64: base64 }),
    });
    httpStatus = res.status;
    responseJson = await res.json();
    if (!res.ok) {
      errorText = JSON.stringify(responseJson);
    }
  } catch (err) {
    errorText = String(err);
  }

  const latencyMs = Date.now() - startedAt;
  const actualTags = Array.isArray(responseJson?.tags) ? responseJson.tags : [];
  const actualDesc = typeof responseJson?.description === "string" ? responseJson.description.trim() : "";

  const expectedSet = new Set(item.expected_tags.map((t) => t.toLowerCase().trim()));
  const actualSet = new Set(actualTags.map((t) => t.toLowerCase().trim()));

  const matchedCount = [...actualSet].filter((t) => expectedSet.has(t)).length;
  const tagPrecision = actualSet.size > 0 ? matchedCount / actualSet.size : 0;
  const tagRecall = expectedSet.size > 0 ? matchedCount / expectedSet.size : 0;

  const validJsonAndFields = !errorText && Array.isArray(responseJson?.tags) && actualDesc.length > 0;
  const countOk = actualTags.length <= 5;
  const lowercaseOk = actualTags.every((t) => t === t.toLowerCase());
  const personRuleOk = !item.has_person
    ? true
    : actualTags.includes("человек") &&
      !actualTags.some((t) => ["мужчина", "женщина", "девушка", "парень", "ребёнок", "ребенок"].includes(t));

  results.push({
    id: item.id,
    file: item.file,
    httpStatus,
    latencyMs,
    errorText,
    expected_tags: item.expected_tags,
    actual_tags: actualTags,
    expected_description: item.expected_description,
    actual_description: actualDesc,
    metrics: {
      tagPrecision: Number(tagPrecision.toFixed(2)),
      tagRecall: Number(tagRecall.toFixed(2)),
      validJsonAndFields,
      countOk,
      lowercaseOk,
      personRuleOk,
    },
  });

  console.log(`[${item.id}] status=${httpStatus} time=${latencyMs}ms precision=${tagPrecision.toFixed(2)}`);
  await sleep(1500);
}

fs.writeFileSync(OUTPUT_PATH, JSON.stringify(results, null, 2), "utf8");

const total = results.length || 1;
const avg = (fn) => (results.reduce((acc, r) => acc + fn(r), 0) / total * 100).toFixed(1);

console.log("\n=== ИТОГОВЫЕ МЕТРИКИ ===");
console.log(`Успешных ответов (HTTP 200 + JSON): ${avg((r) => (r.metrics.validJsonAndFields ? 1 : 0))}%`);
console.log(`Средняя точность тегов (Precision): ${avg((r) => r.metrics.tagPrecision)}%`);
console.log(`Средняя полнота тегов (Recall): ${avg((r) => r.metrics.tagRecall)}%`);
console.log(`Лимит <= 5 тегов и строчные буквы: ${avg((r) => (r.metrics.countOk && r.metrics.lowercaseOk ? 1 : 0))}%`);
console.log(`Правило "человек" (на фото с людьми): ${avg((r) => (r.metrics.personRuleOk ? 1 : 0))}%`);