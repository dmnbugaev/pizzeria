<template>
  <footer class="site-footer">
    <div class="site-footer__inner">
      <div class="site-footer__col">
        <AppLogo compact />
        <p class="site-footer__tagline">
          Аниме-пиццерия: тянущийся сыр, драматичные лучи скорости и котик-маскот Аки.
        </p>
      </div>

      <nav class="site-footer__col" aria-label="Разделы сайта">
        <h2 class="site-footer__heading">Меню</h2>
        <ul>
          <li><NuxtLink to="/catalog">Каталог</NuxtLink></li>
          <li><NuxtLink to="/cart">Корзина</NuxtLink></li>
          <li><NuxtLink to="/account">Личный кабинет</NuxtLink></li>
          <li><NuxtLink to="/demo">Демо паттернов</NuxtLink></li>
          <li><NuxtLink to="/processes">Процессы BPMN</NuxtLink></li>
        </ul>
      </nav>

      <div class="site-footer__col">
        <h2 class="site-footer__heading">Контакты</h2>
        <address>
          <p>Токио-Сити, ул. Сакуры, 8</p>
          <p><a href="tel:+78005553535">+7 800 555-35-35</a></p>
          <p><a href="mailto:aki@anime-pizza.ru">aki@anime-pizza.ru</a></p>
        </address>
      </div>

      <div class="site-footer__col">
        <h2 class="site-footer__heading">Часы работы</h2>
        <p>Ежедневно 10:00–23:00</p>
        <p>Доставка — до последнего эпизода</p>
      </div>
    </div>
    <p class="site-footer__note">© 2026 Anime Pizza. Сделано Аки 🦊 — без единого кадра задержки.</p>
  </footer>
</template>

<style scoped>
.site-footer {
  margin-top: 4rem;
  border-top: 3px solid var(--color-graphite);
  background: var(--color-graphite);
  color: var(--color-paper);
}

.site-footer__inner {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr));
  gap: 2rem;
  max-width: 72rem;
  margin-inline: auto;
  padding: 2.5rem 1rem 1.5rem;
}

.site-footer :deep(.wordmark) {
  color: var(--color-paper);
}

.site-footer__tagline {
  max-width: 30ch;
  opacity: 0.8;
}

.site-footer__heading {
  margin: 0 0 0.6rem;
  font-family: var(--font-display);
  font-size: 0.95rem;
  font-weight: 800;
  color: var(--color-golden);
}

.site-footer ul {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 0.35rem;
}

.site-footer a {
  color: inherit;
}

.site-footer a:hover {
  color: var(--color-golden);
}

.site-footer address {
  font-style: normal;
}

.site-footer__note {
  margin: 0;
  padding: 1rem;
  text-align: center;
  border-top: 2px dashed rgb(255 253 248 / 0.3);
  font-size: 0.85rem;
  opacity: 0.75;
}
</style>
