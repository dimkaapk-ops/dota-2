import eel
import cv2
import numpy as np
import mss
import os
import re
import requests
import time
import json

eel.init('web')

BUILDS_FILE = 'builds_cache.json'
matchups_cache = {}
META_CACHE_FILE = 'meta_cache.json'
def load_builds():
    if os.path.exists(BUILDS_FILE):
        try:
            with open(BUILDS_FILE, 'r', encoding='utf-8') as f:
                return json.load(f)
        except Exception:
            return {}
    return {}

def save_builds(data):
    with open(BUILDS_FILE, 'w', encoding='utf-8') as f:
        json.dump(data, f, indent=4)

@eel.expose
def scan_dota_screen():
    print("Начинаю прицельное сканирование панели Dire...")
    found_heroes = []
    
    with mss.mss() as sct:
        monitor = sct.monitors[1] 
        screen_width = monitor['width']
        
        top_offset = int(monitor['height'] * 0.02)
        roi_height = int(monitor['height'] * 0.06)
        left_offset = int(screen_width * 0.55) 
        roi_width = int(screen_width * 0.40)
        
        scan_region = {
            "top": monitor['top'] + top_offset,
            "left": monitor['left'] + left_offset,
            "width": roi_width,
            "height": roi_height
        }
        
        screenshot = np.array(sct.grab(scan_region))
        screen_gray = cv2.cvtColor(screenshot, cv2.COLOR_BGRA2GRAY)

    templates_dir = 'templates'
    if not os.path.exists(templates_dir):
        print("Ошибка: Папка templates не найдена!")
        return []

    scales = [0.15, 0.20, 0.25, 0.30, 0.35, 0.40, 0.50] 

    for filename in os.listdir(templates_dir):
        if not filename.endswith('.png'): continue
        try:
            hero_id = int(filename.split('_')[1].split('.')[0])
        except: continue
            
        template_path = os.path.join(templates_dir, filename)
        template = cv2.imread(template_path, 0)
        if template is None: continue

        for scale in scales:
            width = int(template.shape[1] * scale)
            height = int(template.shape[0] * scale)
            if width == 0 or height == 0: continue
            
            resized = cv2.resize(template, (width, height))
            res = cv2.matchTemplate(screen_gray, resized, cv2.TM_CCOEFF_NORMED)
            
            if len(np.where(res >= 0.82)[0]) > 0:
                found_heroes.append(hero_id)
                print(f"✅ Найден герой с ID: {hero_id} в пике Dire!")
                break 
                
    return list(set(found_heroes))

@eel.expose
def get_player_stats(identifier):
    try:
        identifier = str(identifier).strip()
        account_id = None
        
        if re.match(r'^\d{1,20}$', identifier):
            val = int(identifier)
            account_id = val - 76561197960265728 if val > 76561197960265728 else val
        else:
            match = re.match(r'^https:\/\/steamcommunity\.com\/profiles\/(\d{17})\/?$', identifier, re.IGNORECASE)
            if match:
                account_id = int(match.group(1)) - 76561197960265728
            else:
                return None 

        if not account_id or account_id < 0: return None

        headers = {'User-Agent': 'DotaOracle/6.0'}
        profile_url = f"https://api.opendota.com/api/players/{account_id}"
        wl_url = f"https://api.opendota.com/api/players/{account_id}/wl"
        heroes_url = f"https://api.opendota.com/api/players/{account_id}/heroes"

        profile_data = requests.get(profile_url, headers=headers, timeout=10).json()
        wl_data = requests.get(wl_url, headers=headers, timeout=10).json()
        heroes_data = requests.get(heroes_url, headers=headers, timeout=10).json()

        result = profile_data.get("profile", {})
        result["mmr_estimate"] = profile_data.get("mmr_estimate", {})
        result["rank_tier"] = profile_data.get("rank_tier")
        result["leaderboard_rank"] = profile_data.get("leaderboard_rank")
        
        win = wl_data.get("win", 0)
        lose = wl_data.get("lose", 0)
        result["wins"] = win
        result["matches"] = win + lose
        
        if isinstance(heroes_data, list):
            result["top_heroes"] = heroes_data[:5]
        else:
            result["top_heroes"] = []

        return result
    except Exception as e:
        print(f"Ошибка запроса профиля: {e}")
        return None

@eel.expose
def get_matchups(hero_id):
    if hero_id in matchups_cache:
        return matchups_cache[hero_id]
        
    url = f"https://api.opendota.com/api/heroes/{hero_id}/matchups"
    headers = {'User-Agent': 'DotaOracle/6.0'}
    
    for attempt in range(3):
        try:
            res = requests.get(url, headers=headers, timeout=25)
            if res.status_code == 200:
                data = res.json()
                if isinstance(data, list) and len(data) > 0:
                    matchups_cache[hero_id] = data[:100] 
                    return matchups_cache[hero_id]
            elif res.status_code == 429:
                time.sleep(2)
                continue
        except requests.exceptions.ReadTimeout:
            print(f"Повторная попытка скачивания матчапов для {hero_id}...")
    return []

@eel.expose
def generate_item_build(my_hero_id, enemy_ids):
    try:
        # ТЕПЕРЬ ЧИТАЕМ БАЗУ С ДИСКА КАЖДЫЙ РАЗ, КОГДА ТЫ ЖМЕШЬ КНОПКУ!
        builds_db = load_builds()
        hero_id_str = str(my_hero_id)
        
        if hero_id_str in builds_db:
            base_build = builds_db[hero_id_str]
        else:
            headers = {'User-Agent': 'Mozilla/5.0'}
            url = f"https://api.opendota.com/api/heroes/{my_hero_id}/itemPopularity"
            api_success = False
            base_build = {"early": [], "mid": [], "late": [], "extensions": []}
            
            for attempt in range(3):
                try:
                    res = requests.get(url, headers=headers, timeout=10)
                    if res.status_code == 200:
                        popular = res.json()
                        base_build["early"] = list(popular.get("start_game_items", {}).keys())[:3] + list(popular.get("early_game_items", {}).keys())[:3]
                        base_build["mid"] = list(popular.get("mid_game_items", {}).keys())[:5]
                        base_build["late"] = list(popular.get("late_game_items", {}).keys())[:5]
                        base_build["extensions"] = []
                        if base_build["mid"]:
                            api_success = True
                            builds_db[hero_id_str] = base_build
                            save_builds(builds_db)
                            break
                    elif res.status_code == 429:
                        time.sleep(2)
                except:
                    time.sleep(1)
            
            if not api_success:
                base_build = {
                    "early": ["tango", "flask", "branches", "magic_wand", "boots"],
                    "mid": ["black_king_bar", "blink", "travel_boots", "hand_of_midas"],
                    "late": ["assault", "heart", "monkey_king_bar", "sphere"],
                    "extensions": ["mask_of_madness", "bloodthorn", "silver_edge", "satanic"]
                }

        enemy_ids = [int(eid) for eid in enemy_ids if eid]
        situational_items = []
        
        for enemy in enemy_ids:
            if enemy in [13, 17, 46, 62, 70, 114, 44] and "orchid" not in [i["item"] for i in situational_items]:
                situational_items.append({"item": "orchid", "reason": "Эффективно против контроля/эскейпа врага."})
            if enemy in [22, 42, 57, 111, 138] and "spirit_vessel" not in [i["item"] for i in situational_items]:
                situational_items.append({"item": "spirit_vessel", "reason": "Режет мощный отхил и вампиризм врага."})
            if enemy in [25, 31, 74, 75, 101] and "black_king_bar" not in [i["item"] for i in situational_items]:
                situational_items.append({"item": "black_king_bar", "reason": "Защита от сильного магического прокаста/контроля."})
            if enemy in [1, 14, 32, 44, 56, 8] and "ghost" not in [i["item"] for i in situational_items]:
                situational_items.append({"item": "ghost", "reason": "Сейв от направленного физического урона."})

        if not situational_items:
             situational_items.append({"item": "sphere", "reason": "Универсальная защита от направленных заклинаний."})

        return {
            "early": base_build.get("early", []),
            "mid": base_build.get("mid", []),
            "late": base_build.get("late", []),
            "extensions": base_build.get("extensions", []),
            "situational": situational_items
        }
    except Exception as e:
        print(f"Ошибка генерации сборки: {e}")
        return None
# Добавь эту константу где-нибудь в начале файла рядом с BUILDS_FILE = 'builds_cache.json'
META_CACHE_FILE = 'meta_cache.json'

@eel.expose
def get_meta_heroes():
    try:
        res = requests.get("https://api.opendota.com/api/heroStats", headers={'User-Agent': 'DotaOracle/10.0'}, timeout=10)
        if res.status_code != 200:
            return []
        current_data = res.json()

        old_meta = {}
        if os.path.exists(META_CACHE_FILE):
            try:
                with open(META_CACHE_FILE, 'r', encoding='utf-8') as f:
                    old_meta = json.load(f)
            except:
                pass

        new_meta_cache = {}
        enriched_data = []

        for h in current_data:
            hero_id = str(h['id'])
            picks = h.get('8_pick', 1) 
            wins = h.get('8_win', 0)
            
            if picks == 0: picks = 1
            current_wr = round((wins / picks) * 100, 2)
            
            old_wr = old_meta.get(hero_id, current_wr)
            trend = round(current_wr - old_wr, 2)
            
            new_meta_cache[hero_id] = current_wr
            h['current_wr'] = current_wr
            h['wr_trend'] = trend
            enriched_data.append(h)

        with open(META_CACHE_FILE, 'w', encoding='utf-8') as f:
            json.dump(new_meta_cache, f, indent=4)

        return enriched_data
    except Exception as e:
        print(f"Ошибка загрузки меты: {e}")
        return []
@eel.expose
def get_dota_news():
    try:
        # Убрали &maxlength=300 из ссылки, теперь качаем полные тексты!
        url = "https://api.steampowered.com/ISteamNews/GetNewsForApp/v0002/?appid=570&count=10&format=json"
        res = requests.get(url, timeout=10)
        if res.status_code == 200:
            return res.json().get("appnews", {}).get("newsitems", [])
    except Exception as e:
        print(f"Ошибка загрузки новостей: {e}")
    return []=
if __name__ == '__main__':
    print("Запуск Dota 2 Draft Oracle (Live DB Edition)...")
    eel.start('dota-draft-oracle.html', host='127.0.0.1', port=8001, size=(1350, 900), mode='chrome')