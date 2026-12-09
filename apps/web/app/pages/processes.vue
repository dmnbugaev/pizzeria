<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue';
import { useApi } from '~/composables/useApi';
import { endpoints } from '~/utils/endpoints';
import { describeError } from '~/utils/api-error';
import type { ProcessInfo } from '~/types/api';

useHead({ title: 'Процессы BPMN — Anime Pizza' });

const route = useRoute();
const api = useApi();

type Viewer = import('bpmn-js/lib/NavigatedViewer').default;

const processes = ref<ProcessInfo[]>([]);
const selectedId = ref<string>('');
const loading = ref(true);
const error = ref('');
const diagramLoading = ref(false);
const diagramError = ref('');
const diagramReady = ref(false);

const currentDescription = computed(
  () => processes.value.find((process) => process.id === selectedId.value)?.description ?? '',
);

// Подсветка элементов по событиям конкретного заказа (опционально, ?orderId=…)
const highlightOrderId = computed(() => String(route.query.orderId ?? ''));
const highlightedIds = ref<string[]>([]);
const highlightLoading = ref(false);
const highlightError = ref('');

// Ограниченный повторный опрос: событие асинхронного процесса может появиться
// в API чуть позже успешного checkout, поэтому пустой ответ — не финал.
const HIGHLIGHT_MAX_ATTEMPTS = 4;
const HIGHLIGHT_RETRY_DELAY_MS = 1200;
let highlightsGeneration = 0;
let highlightsTimer: ReturnType<typeof setTimeout> | null = null;
let highlightsTimerResolve: (() => void) | null = null;

function cancelHighlightPolling() {
  highlightsGeneration += 1;
  if (highlightsTimer) {
    clearTimeout(highlightsTimer);
    highlightsTimer = null;
  }
  if (highlightsTimerResolve) {
    highlightsTimerResolve();
    highlightsTimerResolve = null;
  }
}

const containerRef = useTemplateRef<HTMLElement>('container');
let viewer: Viewer | null = null;

async function loadProcesses() {
  loading.value = true;
  error.value = '';
  try {
    processes.value = await api.get<ProcessInfo[]>(endpoints.processes.list);
    if (processes.value.length > 0 && !selectedId.value) {
      selectedId.value = processes.value[0]?.id ?? '';
    }
  } catch (e) {
    error.value = describeError(e);
  } finally {
    loading.value = false;
  }
}

async function loadDiagram(id: string) {
  if (!id || !import.meta.client) return;
  diagramLoading.value = true;
  diagramError.value = '';
  diagramReady.value = false;
  highlightedIds.value = [];
  // Смена диаграммы отменяет незавершённый опрос подсветки предыдущего процесса.
  cancelHighlightPolling();
  try {
    if (!viewer) {
      const { default: NavigatedViewer } = await import('bpmn-js/lib/NavigatedViewer');
      viewer = new NavigatedViewer({ container: containerRef.value as HTMLElement });
    }
    const xml = await api.getText(endpoints.processes.xml(id));
    await viewer.importXML(xml);
    showInitialViewport();
    diagramReady.value = true;
    if (highlightOrderId.value) await loadHighlights(id);
  } catch (e) {
    diagramError.value = describeError(e);
  } finally {
    diagramLoading.value = false;
  }
}

async function loadHighlights(processId: string) {
  if (!viewer) return;
  cancelHighlightPolling();
  const generation = highlightsGeneration;
  highlightLoading.value = true;
  highlightError.value = '';
  try {
    for (let attempt = 0; attempt < HIGHLIGHT_MAX_ATTEMPTS; attempt++) {
      if (generation !== highlightsGeneration) return;
      let events: { elementId: string }[];
      try {
        events = await api.get<{ elementId: string }[]>(endpoints.processes.events, {
          processId,
          orderId: highlightOrderId.value,
        });
      } catch (e) {
        if (generation !== highlightsGeneration) return;
        // Подсветка — необязательное дополнение, но об ошибке сообщаем,
        // чтобы пользователь понимал, почему элементы не подсвечены.
        highlightError.value = describeError(e);
        highlightedIds.value = [];
        return;
      }
      if (generation !== highlightsGeneration) return;
      if (events.length > 0) {
        const canvas = viewer.get('canvas') as { addMarker: (id: string, cls: string) => void };
        for (const event of events) {
          try {
            canvas.addMarker(event.elementId, 'bpmn-highlight');
          } catch {
            // элемент мог отсутствовать на диаграмме
          }
        }
        highlightedIds.value = events.map((e) => e.elementId);
        return;
      }
      // Пустой ответ: события могут появиться позже — повторяем ограниченное число раз.
      if (attempt < HIGHLIGHT_MAX_ATTEMPTS - 1) {
        await new Promise<void>((resolve) => {
          highlightsTimerResolve = resolve;
          highlightsTimer = setTimeout(() => {
            highlightsTimer = null;
            highlightsTimerResolve = null;
            resolve();
          }, HIGHLIGHT_RETRY_DELAY_MS);
        });
      }
    }
    highlightedIds.value = [];
  } finally {
    if (generation === highlightsGeneration) {
      highlightLoading.value = false;
      highlightsTimer = null;
      highlightsTimerResolve = null;
    }
  }
}

interface ProcessCanvas {
  zoom(level?: number | 'fit-viewport'): number;
  scrollToElement(id: string): void;
}

function canvasOf(): ProcessCanvas | null {
  if (!viewer) return null;
  return viewer.get('canvas') as ProcessCanvas;
}

function zoomIn() {
  const canvas = canvasOf();
  if (canvas) canvas.zoom(Math.min(4, (currentZoom() ?? 1) * 1.2));
}

function zoomOut() {
  const canvas = canvasOf();
  if (canvas) canvas.zoom(Math.max(0.2, (currentZoom() ?? 1) / 1.2));
}

function fitViewport() {
  canvasOf()?.zoom('fit-viewport');
}

function showInitialViewport() {
  const canvas = canvasOf();
  if (!canvas || !viewer) return;
  canvas.zoom('fit-viewport');
  if ((currentZoom() ?? 1) >= 1) return;
  canvas.zoom(1);
  const registry = viewer.get('elementRegistry') as {
    filter(predicate: (element: { id: string; type: string }) => boolean): { id: string; type: string }[];
  };
  const startEvent = registry.filter((element) => element.type === 'bpmn:StartEvent')[0];
  if (startEvent) canvas.scrollToElement(startEvent.id);
}

function currentZoom(): number | null {
  if (!viewer) return null;
  const canvas = viewer.get('canvas') as { zoom: (mode?: string) => number };
  return typeof canvas.zoom === 'function' ? canvas.zoom() : null;
}

const wrapperRef = useTemplateRef<HTMLElement>('wrapper');

async function toggleFullscreen() {
  const el = wrapperRef.value;
  if (!el) return;
  if (document.fullscreenElement) {
    await document.exitFullscreen();
  } else {
    await el.requestFullscreen();
  }
}

async function exportSvg() {
  if (!viewer) return;
  try {
    const { svg } = await viewer.saveSVG();
    const blob = new Blob([svg], { type: 'image/svg+xml' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `process-${selectedId.value}.svg`;
    link.click();
    URL.revokeObjectURL(url);
  } catch (e) {
    diagramError.value = describeError(e);
  }
}

watch(selectedId, (id) => {
  if (id) void loadDiagram(id);
});

onMounted(loadProcesses);

onBeforeUnmount(() => {
  cancelHighlightPolling();
  viewer?.destroy();
  viewer = null;
});
</script>

<template>
  <div class="processes-page">
    <h1 class="fluid-h1">Бизнес-процессы (BPMN)</h1>
    <p class="processes-page__lead">
      Диаграммы процессов пиццерии: от оформления заказа до выдачи. Можно масштабировать,
      развернуть на весь экран и выгрузить в SVG.
    </p>

    <StateBlock v-if="loading" status="loading" title="Загружаем список процессов…" />
    <StateBlock v-else-if="error" status="error" :message="error" @retry="loadProcesses" />
    <StateBlock v-else-if="processes.length === 0" status="empty" title="Процессы не найдены" message="API процессов вернуло пустой список." />

    <template v-else>
      <fieldset class="processes-page__picker">
        <legend class="visually-hidden">Выбор процесса</legend>
        <label v-for="process in processes" :key="process.id" class="chip">
          <input v-model="selectedId" type="radio" name="process" :value="process.id" />
          <span>{{ process.name }}</span>
        </label>
      </fieldset>
      <p v-if="currentDescription" class="processes-page__desc">{{ currentDescription }}</p>

      <ClientOnly>
        <div ref="wrapper" class="processes-page__viewer panel-ink">
          <div class="processes-page__toolbar" role="toolbar" aria-label="Управление диаграммой">
            <button type="button" class="btn btn--ghost btn--sm" @click="zoomIn">+ Приблизить</button>
            <button type="button" class="btn btn--ghost btn--sm" @click="zoomOut">− Отдалить</button>
            <button type="button" class="btn btn--ghost btn--sm" @click="fitViewport">Вписать</button>
            <button type="button" class="btn btn--ghost btn--sm" @click="toggleFullscreen">Во весь экран</button>
            <button type="button" class="btn btn--ghost btn--sm" :disabled="!diagramReady" @click="exportSvg">
              Скачать SVG
            </button>
          </div>

          <div v-if="diagramLoading" class="processes-page__state" role="status">Загружаем диаграмму…</div>
          <p v-else-if="diagramError" class="error-msg processes-page__state" role="alert">{{ diagramError }}</p>
          <div ref="container" class="processes-page__canvas" aria-label="BPMN-диаграмма процесса" />
        </div>
        <template #fallback>
          <div class="panel-ink processes-page__viewer processes-page__state" role="status">Готовим просмотрщик…</div>
        </template>
      </ClientOnly>

      <p v-if="highlightedIds.length > 0" class="processes-page__highlight-note" role="status">
        Подсвечены элементы по событиям заказа: {{ highlightedIds.length }}.
      </p>
      <p v-else-if="highlightLoading && highlightOrderId" class="processes-page__highlight-note" role="status">
        Ищем события заказа для подсветки…
      </p>
      <p v-else-if="highlightError" class="error-msg processes-page__highlight-note" role="alert">{{ highlightError }}</p>
    </template>
  </div>
</template>

<style scoped>
.processes-page h1 {
  margin-top: 0.5rem;
}

.processes-page__lead {
  max-width: 64ch;
}

.processes-page__picker {
  border: 0;
  margin: 1rem 0 0;
  padding: 0;
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}

.chip {
  display: inline-flex;
}

.chip input {
  position: absolute;
  opacity: 0;
  width: 1px;
  height: 1px;
}

.chip span {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  padding: 0 1rem;
  border: 3px solid var(--color-graphite);
  border-radius: 999px;
  background: var(--color-paper);
  font-weight: 700;
  cursor: pointer;
}

.chip input:checked + span {
  background: var(--color-golden);
}

.chip input:focus-visible + span {
  outline: 3px solid var(--color-primary);
  outline-offset: 2px;
}

.processes-page__desc {
  margin: 0.75rem 0 0;
  opacity: 0.8;
}

.processes-page__viewer {
  margin-top: 1.25rem;
  background: var(--color-paper);
  overflow: hidden;
}

.processes-page__viewer:fullscreen {
  border-radius: 0;
}

.processes-page__toolbar {
  display: flex;
  gap: 0.4rem;
  flex-wrap: wrap;
  padding: 0.6rem 0.75rem;
  border-bottom: 3px solid var(--color-graphite);
  background: var(--color-cream);
}

.processes-page__canvas {
  width: 100%;
  height: min(70dvh, 36rem);
}

.processes-page__state {
  padding: 2rem;
  text-align: center;
  font-weight: 700;
}

.processes-page__highlight-note {
  margin-top: 0.75rem;
  font-size: 0.9rem;
}

/* Подсветка элементов по событиям заказа */
:deep(.bpmn-highlight .djs-visual > :nth-child(1)) {
  stroke: var(--color-primary) !important;
  stroke-width: 4px !important;
  fill: rgb(230 57 70 / 0.15) !important;
}
</style>
