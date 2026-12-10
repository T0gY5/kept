import json
import math
import os

import tiktoken
from PIL import Image

enc = tiktoken.get_encoding("cl100k_base")

# Используем реальный промпт из твоей Edge Function
PROMPT = """Посмотри на фото и верни ТОЛЬКО JSON без пояснений и без markdown:
{"tags": ["тег1", "тег2", "тег3", "тег4", "тег5"], "description": "одно короткое предложение"}

Правила:
- Теги на русском, строчными буквами, одно-два слова, не больше 5 штук.
- Указывай только то, что чётко видно на фото. Если сомневаешься, не пиши этот тег (лучше 3 точных тега, чем 5 с ошибкой).
- Для животных добавляй и общее слово, и ласковое: например "кошка" и "котик", "собака" и "пёсик".
- Описание: одно короткое предложение на русском.
- Если на фото человек, называй его только словом "человек". Не определяй личность, имя, возраст и пол."""

def estimate_gemini_image_tokens(image_path: str) -> int:
    """Расчёт токенов изображения для Gemini 2.5 Flash по размеру в пикселях."""
    if not os.path.exists(image_path):
        return 258  # Базовое значение, если файл не найден локально
    with Image.open(image_path) as img:
        w, h = img.size
    if w <= 384 and h <= 384:
        return 258
    tiles_w = math.ceil(w / 768)
    tiles_h = math.ceil(h / 768)
    return tiles_w * tiles_h * 258

with open("eval_results.json", "r", encoding="utf-8") as f:
    results = json.load(f)

prompt_text_tokens = len(enc.encode(PROMPT))
print(f"Токенов в тексте промпта: {prompt_text_tokens}\n")

grand_input_tokens = 0
grand_output_tokens = 0

for item in results:
    actual_str = json.dumps(
        {"tags": item["actual_tags"], "description": item["actual_description"]},
        ensure_ascii=False,
    )
    output_tokens = len(enc.encode(actual_str))

    # Если в eval_results.json уже сохранены реальные данные из usageMetadata API:
    if "usage" in item and "promptTokenCount" in item["usage"]:
        total_input = item["usage"]["promptTokenCount"]
        output_tokens = item["usage"].get("candidatesTokenCount", output_tokens)
        image_tokens = max(0, total_input - prompt_text_tokens)
    else:
        # Иначе считаем токены фото по его разрешению (укажи путь в поле image_path, если нужно)
        img_path = item.get("image_path", f"images/{item['id']}.jpg")
        image_tokens = estimate_gemini_image_tokens(img_path)
        total_input = prompt_text_tokens + image_tokens

    total_for_item = total_input + output_tokens
    grand_input_tokens += total_input
    grand_output_tokens += output_tokens

    print(
        f"{item['id']}: "
        f"вход = {total_input} (промпт {prompt_text_tokens} + фото {image_tokens}), "
        f"выход = {output_tokens} | ИТОГО = {total_for_item} токенов"
    )

grand_total = grand_input_tokens + grand_output_tokens
count = len(results)

print("\n--- ОБЩАЯ СТАТИСТИКА ---")
print(f"Обработано фото: {count}")
print(f"Всего входных токенов (промпт + фото): {grand_input_tokens}")
print(f"Всего выходных токенов (ответы): {grand_output_tokens}")
print(f"ОБЩИЙ РАСХОД ТОКЕНОВ: {grand_total}")
if count > 0:
    print(f"Средний расход на 1 фото: {grand_total / count:.1f} токенов")
    
