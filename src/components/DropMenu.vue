<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
defineProps<{ label: string; hover?: boolean }>()
const root = ref<HTMLElement>()
const trigger = ref<HTMLButtonElement>()
const open = ref(false)
function outside(event: Event) {
  if (!root.value?.contains(event.target as Node)) open.value = false
}
function escape() {
  open.value = false
  trigger.value?.focus()
}
onMounted(() => {
  document.addEventListener('pointerdown', outside)
  document.addEventListener('focusin', outside)
})
onUnmounted(() => {
  document.removeEventListener('pointerdown', outside)
  document.removeEventListener('focusin', outside)
})
</script>
<template>
  <div ref="root" class="dropdown" @mouseenter="hover && (open = true)" @mouseleave="hover && (open = false)"
       @keydown.esc.stop="escape">
    <button ref="trigger" class="trigger" :aria-label="label" :aria-expanded="open"
            @keydown.down.prevent="open = true" @click="open = (hover && $event.detail > 0) || !open">
      <slot name="trigger">{{ label }}</slot>
    </button>
    <div v-if="open" class="choices" @click="open = false"><slot /></div>
  </div>
</template>
<style scoped>
.dropdown { position: relative; height: 100% }
.trigger { width: 100%; height: 100%; padding: 0 .65rem; display: flex; align-items: center }
.trigger:hover, .trigger[aria-expanded=true] { background: var(--selection) }
.choices { position: absolute; top: 100%; left: 0; width: max-content; z-index: 8; background: var(--paper); border: 1px solid var(--line); border-radius: 7px; box-shadow: 0 5px 16px #25394e22; font-size: .99rem; color: #414141; max-height: 76vh; overflow: auto }
.choices :deep(:is(a,button)) { display: block; text-align: left; width: 100%; padding: .33rem 1rem; line-height: 1.15 }
.choices :deep(:is(a,button):hover), .choices :deep(:focus-visible) { background: var(--selection) }
.choices :deep(.indent) { padding-left: 2.2rem }
.choices :deep(.separator) { border-top: 1px solid var(--line) }
</style>
