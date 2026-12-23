<script setup lang="ts">
import { onMounted, ref } from 'vue'
defineProps<{ title: string; badge?: string }>()
defineEmits<{ close: [] }>()
const element = ref<HTMLDialogElement>()
onMounted(() => element.value!.showModal())
</script>

<template>
  <dialog ref="element" :class="{ full: badge }" :aria-label="title" @cancel.prevent="$emit('close')">
    <div class="caption">
      <b v-if="badge">{{ badge }}</b><span>{{ title }}</span>
      <button aria-label="Закрыть" title="Закрыть" @click="$emit('close')">×</button>
    </div>
    <slot />
  </dialog>
</template>

<style scoped>
dialog {
  border: 1px solid #9c9b96;
  padding: 0;
  background: var(--paper);
  color: #333;
  min-width: 30rem;
  font-size: .95rem;
  box-shadow: 1px 3px 7px #0005;
  max-height: 94vh;
}
dialog.full { width: 100vw; height: 100dvh; max-width: none; max-height: none; margin: 0; border: 0; overflow: hidden }
.full .caption { height: 3.25rem; padding-left: 0; background: #ccc9be; gap: .4rem }
.full .caption b { background: linear-gradient(45deg,#484848,#858585); color: white; font: bold 2.2rem/3.25rem Arial; width: 3.25rem; text-align: center }
.full .caption span { flex: 1; overflow: hidden; white-space: nowrap; text-overflow: ellipsis }
dialog::backdrop { background: #0002 }
.caption {
  background: linear-gradient(#e9e7e1, #ccc8bd 30%);
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-left: 1rem;
  min-height: 2.55rem;
}
.caption button { width: 2.5rem; height: 2.5rem; font-size: 1.6rem }
.caption button:hover { color: white; background: #be4642 }
</style>
