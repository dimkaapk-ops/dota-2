import requests
import json
import time
import os

BUILDS_FILE = 'builds_cache.json'

# Белый список базовых предметов, которые не из чего не собираются, но они нам нужны в мидгейме
BASIC_ITEMS_WHITELIST = {'blink', 'gem', 'ward_observer', 'ward_sentry', 'dust', 'smoke_of_deceit', 'aghanims_shard'}

def create_full_library():
    print("🚀 Запуск УМНОГО парсера (Анализ рецептов в реальном времени)...")
    headers = {'User-Agent': 'Mozilla/5.0'}
    
    print("📖 Изучаю актуальную базу предметов и их рецепты...")
    try:
        items_res = requests.get("https://api.opendota.com/api/constants/items", headers=headers, timeout=10)
        detailed_items = items_res.json()
        
        id_to_data = {}
        for name, data in detailed_items.items():
            if "id" in data:
                id_to_data[str(data["id"])] = {
                    "name": name,
                    "cost": data.get("cost", 0),
                    # МАГИЯ ЗДЕСЬ: Проверяем, собирается ли предмет из чего-то. 
                    # Если компонентов нет (null или пусто) - это базовый кусок (Demon Edge, Relic и тд)
                    "is_basic": not bool(data.get("components")),
                    "is_recipe": data.get("recipe", False)
                }
        print("✅ Все рецепты и компоненты изучены!")
    except Exception as e:
        print("❌ Ошибка загрузки базы.")
        return

    print("📥 Получаю список героев...")
    try:
        heroes_res = requests.get("https://api.opendota.com/api/heroes", headers=headers, timeout=10)
        heroes = heroes_res.json()
    except:
        return
        
    total = len(heroes)
    builds_db = {}

    for i, hero in enumerate(heroes, 1):
        hero_id = str(hero['id'])
        name = hero['localized_name']
        
        print(f"[{i}/{total}] Собираю билд для: {name}...")
        url = f"https://api.opendota.com/api/heroes/{hero_id}/itemPopularity"
        
        success = False
        for attempt in range(3):
            try:
                res = requests.get(url, headers=headers, timeout=10)
                if res.status_code == 200:
                    popular = res.json()
                    seen_items = set() 
                    
                    def pick_items(counts, stage, limit, max_gold=None):
                        if not counts: return []
                        sorted_ids = sorted(counts.keys(), key=lambda k: counts[k], reverse=True)
                        
                        valid = []
                        curr_g = 0
                        
                        for iid in sorted_ids:
                            if iid not in id_to_data: continue
                            info = id_to_data[iid]
                            nm = info["name"]
                            cst = info["cost"]
                            is_basic = info["is_basic"]
                            is_recipe = info["is_recipe"]
                            
                            # 1. Выкидываем рецепты везде
                            if is_recipe or "recipe" in nm: continue
                            
                            # 2. Шард нельзя на старте
                            if stage in ["start", "laning"] and nm == "aghanims_shard": continue
                            
                            # 3. АНАЛИЗ РЕЦЕПТОВ (Убиваем все базовые куски)
                            if stage in ["mid", "late", "ext"]:
                                # Если предмет базовый (не собирается) и это не Блинк - в мусор!
                                if is_basic and nm not in BASIC_ITEMS_WHITELIST:
                                    continue 
                                # Запрещаем дешевую фигню (< 1000 голды) в поздней игре
                                if cst < 1000:
                                    continue
                            
                            # 4. Бюджет на старте
                            if max_gold is not None:
                                if curr_g + cst > max_gold: continue
                                curr_g += cst
                                
                            # 5. Анти-дубликат
                            if nm in seen_items: continue 
                            
                            valid.append(nm)
                            seen_items.add(nm)
                            if len(valid) >= limit: break
                            
                        return valid

                    start_items = pick_items(popular.get("start_game_items", {}), "start", 5, 600)
                    laning_items = pick_items(popular.get("early_game_items", {}), "laning", 3)
                    mid_items = pick_items(popular.get("mid_game_items", {}), "mid", 5)
                    late_items = pick_items(popular.get("late_game_items", {}), "late", 5)
                    
                    ext_counts = {}
                    for k, v in popular.get("late_game_items", {}).items(): ext_counts[k] = ext_counts.get(k, 0) + v
                    for k, v in popular.get("mid_game_items", {}).items(): ext_counts[k] = ext_counts.get(k, 0) + v
                    
                    extensions = pick_items(ext_counts, "ext", 10)
                    
                    builds_db[hero_id] = {
                        "early": start_items + laning_items,
                        "mid": mid_items,
                        "late": late_items,
                        "extensions": extensions
                    }
                    success = True
                    break
                elif res.status_code == 429: time.sleep(5)
                else: time.sleep(2)
            except: time.sleep(2)
                
        if not success: print(f"   ❌ Ошибка для {name}.")
        time.sleep(0.5)

    with open(BUILDS_FILE, 'w', encoding='utf-8') as f:
        json.dump(builds_db, f, indent=4)
        
    print(f"\n🎉 ГОТОВО! Билды сгенерированы на основе реальных рецептов!")

if __name__ == '__main__':
    create_full_library()