# Концептуальная ER-модель (нотация Чена)

Модель построена в нотации Чена: **сущности** — прямоугольники,
**связи** — ромбы, **атрибуты** — овалы, **идентификаторы** — подчёркнутые
овалы, кардинальности — подписи «1»/«N» на линиях, **полное участие** —
двойная линия, частичное — одинарная. Это НЕ Crow's Foot и НЕ Mermaid ER.

Ниже — явный SVG (renderer-neutral: любой просмотрщик SVG). **Рендеринг
SVG визуально не проверялся в браузере** — при расхождении координат
ориентируйтесь на текстовую спецификацию под диаграммой.

```svg
<svg xmlns="http://www.w3.org/2000/svg" width="980" height="640" font-family="sans-serif" font-size="12">
  <!-- Сущности -->
  <rect x="40" y="60" width="130" height="44" fill="#fff" stroke="#000"/>
  <text x="105" y="86" text-anchor="middle">ПОЛЬЗОВАТЕЛЬ</text>

  <rect x="420" y="60" width="130" height="44" fill="#fff" stroke="#000"/>
  <text x="485" y="86" text-anchor="middle">ЗАКАЗ</text>

  <rect x="800" y="60" width="140" height="44" fill="#fff" stroke="#000"/>
  <text x="870" y="86" text-anchor="middle">ПРОДУКТ</text>

  <rect x="420" y="240" width="130" height="44" fill="#fff" stroke="#000"/>
  <text x="485" y="266" text-anchor="middle">ПОЗИЦИЯ ЗАКАЗА</text>

  <rect x="60" y="240" width="130" height="44" fill="#fff" stroke="#000"/>
  <text x="125" y="266" text-anchor="middle">ОПЛАТА</text>

  <rect x="60" y="420" width="130" height="44" fill="#fff" stroke="#000"/>
  <text x="125" y="446" text-anchor="middle">ДОСТАВКА</text>

  <rect x="60" y="580" width="130" height="44" fill="#fff" stroke="#000"/>
  <text x="125" y="606" text-anchor="middle">КУРЬЕР</text>

  <rect x="800" y="240" width="140" height="44" fill="#fff" stroke="#000"/>
  <text x="870" y="266" text-anchor="middle">АКЦИЯ</text>

  <!-- Связи (ромбы) -->
  <polygon points="300,82 340,60 380,82 340,104" fill="#fff" stroke="#000"/>
  <text x="340" y="86" text-anchor="middle">оформляет</text>

  <polygon points="640,82 680,60 720,82 680,104" fill="#fff" stroke="#000"/>
  <text x="680" y="86" text-anchor="middle">содержит</text>

  <polygon points="300,262 340,240 380,262 340,284" fill="#fff" stroke="#000"/>
  <text x="340" y="266" text-anchor="middle">оплачивается</text>

  <polygon points="300,442 340,420 380,442 340,464" fill="#fff" stroke="#000"/>
  <text x="340" y="446" text-anchor="middle">доставляется</text>

  <polygon points="140,532 180,510 220,532 180,554" fill="#fff" stroke="#000"/>
  <text x="180" y="536" text-anchor="middle">выполняет</text>

  <polygon points="640,262 680,240 720,262 680,284" fill="#fff" stroke="#000"/>
  <text x="680" y="266" text-anchor="middle">применяется</text>

  <!-- Линии связей -->
  <line x1="170" y1="82" x2="300" y2="82" stroke="#000"/>
  <line x1="380" y1="82" x2="420" y2="82" stroke="#000"/>
  <text x="255" y="76">1</text><text x="400" y="76">N</text>

  <line x1="550" y1="82" x2="640" y2="82" stroke="#000"/>
  <!-- двойная линия: полное участие позиции в заказе -->
  <line x1="720" y1="82" x2="800" y2="82" stroke="#000"/>
  <text x="590" y="76">1</text><text x="770" y="76">N</text>

  <line x1="420" y1="262" x2="380" y2="262" stroke="#000"/>
  <line x1="300" y1="262" x2="190" y2="262" stroke="#000"/>
  <line x1="300" y1="267" x2="190" y2="267" stroke="#000"/>
  <text x="395" y="256">1</text><text x="240" y="256">1</text>

  <line x1="485" y1="104" x2="485" y2="240" stroke="#000"/>
  <line x1="490" y1="104" x2="490" y2="240" stroke="#000"/>
  <text x="496" y="180">1</text><text x="496" y="230">N</text>

  <line x1="125" y1="284" x2="125" y2="420" stroke="#000"/>
  <text x="132" y="350">1</text><text x="132" y="410">0..1</text>

  <line x1="125" y1="464" x2="140" y2="510" stroke="#000"/>
  <line x1="180" y1="554" x2="150" y2="580" stroke="#000"/>
  <text x="196" y="500">N</text><text x="158" y="572">1</text>

  <line x1="550" y1="262" x2="640" y2="262" stroke="#000"/>
  <line x1="720" y1="262" x2="800" y2="262" stroke="#000"/>
  <text x="600" y="256">N</text><text x="770" y="256">0..1</text>

  <!-- Атрибуты ПОЛЬЗОВАТЕЛЬ -->
  <ellipse cx="40" cy="20" rx="34" ry="14" fill="#fff" stroke="#000"/>
  <text x="40" y="24" text-anchor="middle" text-decoration="underline">user_id</text>
  <line x1="74" y1="26" x2="90" y2="60" stroke="#000"/>
  <ellipse cx="140" cy="20" rx="30" ry="14" fill="#fff" stroke="#000"/>
  <text x="140" y="24" text-anchor="middle">email</text>
  <line x1="130" y1="34" x2="120" y2="60" stroke="#000"/>
  <ellipse cx="225" cy="20" rx="26" ry="14" fill="#fff" stroke="#000"/>
  <text x="225" y="24" text-anchor="middle">роль</text>
  <line x1="205" y1="32" x2="165" y2="60" stroke="#000"/>

  <!-- Атрибуты ЗАКАЗ -->
  <ellipse cx="420" cy="20" rx="40" ry="14" fill="#fff" stroke="#000"/>
  <text x="420" y="24" text-anchor="middle" text-decoration="underline">номер</text>
  <line x1="440" y1="32" x2="460" y2="60" stroke="#000"/>
  <ellipse cx="520" cy="20" rx="36" ry="14" fill="#fff" stroke="#000"/>
  <text x="520" y="24" text-anchor="middle">статус</text>
  <line x1="515" y1="34" x2="505" y2="60" stroke="#000"/>
  <ellipse cx="600" cy="20" rx="44" ry="14" fill="#fff" stroke="#000"/>
  <text x="600" y="24" text-anchor="middle">сумма (коп.)</text>
  <line x1="570" y1="30" x2="535" y2="60" stroke="#000"/>

  <!-- Атрибуты ПРОДУКТ -->
  <ellipse cx="800" cy="20" rx="34" ry="14" fill="#fff" stroke="#000"/>
  <text x="800" y="24" text-anchor="middle" text-decoration="underline">sku</text>
  <line x1="820" y1="32" x2="845" y2="60" stroke="#000"/>
  <ellipse cx="900" cy="20" rx="52" ry="14" fill="#fff" stroke="#000"/>
  <text x="900" y="24" text-anchor="middle">цена (коп.)</text>
  <line x1="880" y1="30" x2="880" y2="60" stroke="#000"/>

  <!-- Атрибуты ОПЛАТА -->
  <ellipse cx="30" cy="200" rx="34" ry="14" fill="#fff" stroke="#000"/>
  <text x="30" y="204" text-anchor="middle" text-decoration="underline">payment_id</text>
  <line x1="55" y1="210" x2="80" y2="240" stroke="#000"/>
  <ellipse cx="140" cy="200" rx="36" ry="14" fill="#fff" stroke="#000"/>
  <text x="140" y="204" text-anchor="middle">статус</text>
  <line x1="140" y1="214" x2="140" y2="240" stroke="#000"/>

  <!-- Атрибуты ДОСТАВКА -->
  <ellipse cx="30" cy="380" rx="36" ry="14" fill="#fff" stroke="#000"/>
  <text x="30" y="384" text-anchor="middle">адрес</text>
  <line x1="55" y1="390" x2="80" y2="420" stroke="#000"/>
  <ellipse cx="140" cy="380" rx="44" ry="14" fill="#fff" stroke="#000"/>
  <text x="140" y="384" text-anchor="middle">тариф (коп.)</text>
  <line x1="140" y1="394" x2="140" y2="420" stroke="#000"/>

  <!-- Атрибуты ПОЗИЦИЯ ЗАКАЗА -->
  <ellipse cx="420" cy="330" rx="46" ry="14" fill="#fff" stroke="#000"/>
  <text x="420" y="334" text-anchor="middle">количество</text>
  <line x1="445" y1="322" x2="465" y2="284" stroke="#000"/>
  <ellipse cx="540" cy="330" rx="56" ry="14" fill="#fff" stroke="#000"/>
  <text x="540" y="334" text-anchor="middle">цена снапшот</text>
  <line x1="520" y1="322" x2="505" y2="284" stroke="#000"/>
</svg>
```

## Текстовая спецификация (нормативная)

| Связь | Сущности | Кардинальность | Участие |
|---|---|---|---|
| оформляет | ПОЛЬЗОВАТЕЛЬ — ЗАКАЗ | 1 : N | ПОЛЬЗОВАТЕЛЬ частичное; ЗАКАЗ полное (двойная линия) |
| содержит | ЗАКАЗ — ПОЗИЦИЯ ЗАКАЗА | 1 : N | ПОЗИЦИЯ полное |
| включает | ПОЗИЦИЯ ЗАКАЗА — ПРОДУКТ | N : 1 | ПРОДУКТ частичное (снапшот позволяет удаление продукта) |
| оплачивается | ЗАКАЗ — ОПЛАТА | 1 : 1 | ОПЛАТА полное |
| доставляется | ЗАКАЗ — ДОСТАВКА | 1 : 0..1 | ДОСТАВКА полное (только для DELIVERY) |
| выполняет | КУРЬЕР — ДОСТАВКА | 1 : N | ДОСТАВКА частичное (до назначения курьера) |
| применяется | ЗАКАЗ — АКЦИЯ | N : 0..1 | частичное с обеих сторон |

Идентификаторы (подчёркнутые атрибуты): ПОЛЬЗОВАТЕЛЬ.user_id,
ЗАКАЗ.номер, ПРОДУКТ.sku, ОПЛАТА.payment_id. Слабые сущности не
используются; ПОЗИЦИЯ ЗАКАЗА идентифицируется суррогатным ключом и
полностью зависит от ЗАКАЗА (фактически — слабая сущность по смыслу).

Диаграмма покрывает ядро домена; полные 40 таблиц с атрибутами — в
[database.md](./database.md) (физическая модель).
