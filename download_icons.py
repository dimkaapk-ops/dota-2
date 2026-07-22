import os
import requests

# Создаем папку templates, если ее еще нет
if not os.path.exists('templates'):
    os.makedirs('templates')

print("Связываемся с OpenDota...")
try:
    # Получаем актуальный список всех героев
    heroes = requests.get('https://api.opendota.com/api/heroStats').json()
    
    print(f"Найдено героев: {len(heroes)}. Начинаем скачивание...")
    
    for hero in heroes:
        hero_id = hero['id']
        hero_name = hero['localized_name']
        
        # Ссылка на маленькую горизонтальную иконку героя
        img_url = 'https://cdn.cloudflare.steamstatic.com' + hero['icon']
        
        # Скачиваем саму картинку
        img_data = requests.get(img_url).content
        
        # Сохраняем в папку под нужным форматом (например, hero_2.png)
        file_path = os.path.join('templates', f'hero_{hero_id}.png')
        with open(file_path, 'wb') as handler:
            handler.write(img_data)
            
        print(f"Скачан: {hero_name} (ID: {hero_id})")

    print("\n✅ Успех! Все 124+ иконки успешно скачаны в папку templates.")
    
except Exception as e:
    print("Произошла ошибка:", e)