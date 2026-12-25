<script setup lang="ts">
import { computed, ref, watch, useId } from 'vue'
import { Check, Search, X } from '@lucide/vue'
import { activeUsers, userName } from '../users'

const props=withDefaults(defineProps<{label?:string; searchLabel?:string; limit?:number; inline?:boolean}>(),{
  label:'Визирующие',searchLabel:'Найти визирующего',limit:30
})
const listId=useId()
const selected = defineModel<string[]>({required:true})
const query = ref('')
const input = ref<HTMLInputElement>()
const open = ref(false)
const cursor = ref(0)
const options = ref<HTMLElement>()
const above=ref(false)
const height=ref(176)
watch(open,visible => {
  if (!visible || !options.value || props.inline) return
  const box=options.value.getBoundingClientRect()
  const area=options.value.closest('.fields,dialog')?.getBoundingClientRect()
  const below=Math.min(window.innerHeight,area?.bottom ?? window.innerHeight)-box.bottom
  const top=box.top-Math.max(0,area?.top ?? 0)
  above.value=below<190 && top>below
  height.value=Math.max(60,Math.min(176,Math.max(top,below)-10))
})
const normalize = (s:string) => s.toLocaleLowerCase('ru').replaceAll('ё','е')
const results = computed(() => {
  const words = normalize(query.value.trim()).split(/\s+/)
  return activeUsers.value.filter(u => {
    const text = normalize([u.full_name,u.username,u.position,u.department].join(' '))
    return words.every(w => text.includes(w))
  })
})
function toggle(id:string) {
  if (selected.value.includes(id)) selected.value = selected.value.filter(item => item !== id)
  else if (!props.limit || selected.value.length < props.limit) selected.value = [...selected.value,id]
}
function move(direction:number) {
  open.value = true
  const n = results.value.length
  if (!n) return
  cursor.value = (cursor.value+direction+n)%n
  document.getElementById(listId+'-'+cursor.value)?.scrollIntoView({block:'nearest'})
}
function choose() {
  const person = results.value[cursor.value]
  if (open.value && person) toggle(person.id)
  open.value = true
}
function exit(event:FocusEvent) {
  if (!(event.currentTarget as HTMLElement).contains(event.relatedTarget as Node | null)) open.value = false
}
</script>
<template>
  <div class="stage">
    <div class="heading">{{ label }} <span>{{ selected.length }}{{ limit ? ' из '+limit : '' }}</span></div>
    <div class="picker" ref="options" @focusout="exit">
      <div class="search">
        <Search :size="16"/>
        <input ref="input" type="text" role="combobox" :aria-label="searchLabel" :aria-controls="listId"
          :aria-expanded="open" :aria-activedescendant="open && results.length ? listId+'-'+cursor : undefined"
          placeholder="ФИО, должность или подразделение" v-model="query" autocomplete="off"
          @input="open=true; cursor=0" @focus="open=true" @click="open=true"
          @keydown.down.prevent="move(1)" @keydown.up.prevent="move(-1)" @keydown.enter.prevent="choose"
          @keydown.esc.stop.prevent="open=false" />
        <button type="button" v-if="query" title="Очистить поиск" @click="query=''; cursor=0; input?.focus()"><X :size="15"/></button>
        <button type="button" v-if="open" class="done" @click="open=false; query=''; cursor=0">Готово</button>
      </div>
      <div v-if="open" class="results" :class="{above,inline}" :style="{maxHeight:height+'px'}" role="listbox" :id="listId" aria-label="Сотрудники" aria-multiselectable="true">
        <p v-if="!results.length">Сотрудники не найдены</p>
        <button v-for="(u,i) in results" :id="listId+'-'+i" :key="u.id" type="button" role="option"
          :aria-selected="selected.includes(u.id)" :disabled="limit>0 && selected.length>=limit && !selected.includes(u.id)"
          :class="{pointed:i===cursor}" @mousedown.prevent @click="toggle(u.id); cursor=i">
          <span>{{ u.full_name }} <small>{{ u.username }}</small>
            <small class="meta" v-if="u.position || u.department">{{ [u.position,u.department].filter(Boolean).join(' · ') }}</small>
          </span>
          <Check v-if="selected.includes(u.id)" :size="16"/>
        </button>
      </div>
    </div>
    <div v-for="id in selected" :key="id" class="person">
      <span>{{ userName(id) }} <small v-if="!activeUsers.some(u => u.id===id)">Недоступен</small></span>
      <button type="button" :aria-label="'Убрать '+userName(id)" @click="toggle(id)"><X :size="16"/></button>
    </div>
  </div>
</template>
<style scoped>
.heading,.person,.search,.results button { display:flex; align-items:center; justify-content:space-between; gap:.4rem }
.heading { color:var(--blue); margin-bottom:.35rem }
.heading span,small { font-size:.88em; color:#606975 }
.search { background:white; border-radius:var(--radius); border:1px solid #b3bcc6; padding:.3rem .5rem; color:#777 }
.search:focus-within { border-color:var(--blue) }
.search input { flex:1; min-width:0; border:0; color:#222; outline:0 }
.picker { position:relative }
.results { position:absolute; inset-inline:0; top:calc(100% + 3px); z-index:20; overflow:auto;
  border:1px solid var(--line); border-radius:var(--radius); background:white; box-shadow:0 6px 18px #23374b26 }
.results.inline { position:static; box-shadow:none }
.results.above { top:auto; bottom:calc(100% + 3px) }
.results button,.results p { width:100%; text-align:left; padding:.4rem .55rem; overflow-wrap:anywhere }
.results button[aria-selected=true] { color:#236a41; background:#ebf3e8 }
.results button.pointed,.results button:hover { background:var(--selection) }
.meta { display:block; margin-top:.15rem }
.person { padding:.28rem .4rem; margin-top:.2rem; background:var(--subtle); border-radius:var(--radius); overflow-wrap:anywhere }
.person button,.search button { display:flex }
.done { color:var(--blue); padding:0 .2rem; font-weight:bold }
</style>
