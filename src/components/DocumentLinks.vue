<script setup lang="ts">
import { computed, ref } from 'vue'
import { Link2, X } from '@lucide/vue'
import { documents, formatDate, includesText, type DocumentRow } from '../documents'
import { linkKey, relations, type Incoming, type DocumentLink } from '../incoming'

const props=defineProps<{card:Incoming; row?:DocumentRow; path:string[]; writable:boolean}>()
defineEmits<{open:[row:DocumentRow]}>()
const query=defineModel<string>('query',{required:true})
const relation=ref<DocumentLink['relation']>('references')
const available=computed(()=>documents.value.filter(r=>r.kind==='Входящие' &&
  (!r.incoming || r.incoming.deliveries.length) && (!props.row || linkKey(r)!==linkKey(props.row))))
const byId=computed(()=>new Map(available.value.map(r=>[linkKey(r),r])))
const links=computed(()=>props.card.references ?? [])
const results=computed(()=>{
  const term=query.value.replace(/^№\s*/,'').trim()
  if (!term) return []
  return available.value.filter(r=>!links.value.some(l=>l.id===linkKey(r)) &&
    [r.id,r.subject,...r.incoming?.correspondents.map(c=>c.outgoingNumber) ?? []].some(s=>includesText(s,term))).slice(0,10)
})
const reverse={references:'На документ ссылается', amends:'Изменён документом', revokes:'Отменён документом'}
const entries=computed(()=>{
  const rows=links.value.map((l,i)=>({label:relations[l.relation],target:byId.value.get(l.id ?? ''),index:i}))
  // Old cards have a free-form note. Only resolve exact, visible registration numbers.
  for (const number of props.card.links?.split(/[,;\n]/) ?? []) {
    const target=available.value.find(r=>r.id===number.trim().replace(/^№\s*/,''))
    if (target && !rows.some(r=>r.target===target)) rows.push({label:'Ссылается на',target,index:-1})
  }
  if (props.row) {
    const key=linkKey(props.row)
    for (const target of available.value) {
      const match=target.incoming?.references?.find(l=>l.id===key)
      if (match) rows.push({label:reverse[match.relation],target,index:-1})
    }
  }
  return rows
})
function add(row:DocumentRow) {
  props.card.references=[...links.value,{id:linkKey(row),relation:relation.value}]
  query.value=''
}
</script>

<template>
  <section v-if="writable || entries.length" class="links">
    <strong><Link2 :size="17"/>Связки</strong>
    <template v-if="writable">
      <div class="picker">
        <select v-model="relation" aria-label="Вид связи">
          <option v-for="(label,key) in relations" :key="key" :value="key">{{label}}</option>
        </select>
        <input v-model="query" type="search" aria-label="Связки" placeholder="Номер или название документа">
      </div>
      <small>Выберите ранее отправленный документ. Связка не меняет права доступа и не запускает рассылку.</small>
      <div v-if="query.trim()" class="results">
        <button v-for="item in results" :key="linkKey(item)" @click="add(item)">
          № {{item.id}} от {{formatDate(item.date)}} · {{item.subject}}
        </button>
        <p v-if="!results.length">Нет подходящих документов</p>
      </div>
    </template>
    <div v-for="({label,target,index},i) in entries" :key="i" class="linked">
      <span>{{label}}</span>
      <button v-if="target" class="target" :disabled="path.includes(linkKey(target))" @click="$emit('open',target)">
        № {{target.id}} от {{formatDate(target.date)}} · {{target.subject}}
        <small v-if="path.includes(linkKey(target))"> (уже открыт)</small>
      </button>
      <span v-else>Документ недоступен</span>
      <button v-if="writable && index>=0" aria-label="Удалить связь" @click="card.references?.splice(index,1)"><X :size="17"/></button>
    </div>
  </section>
</template>

<style scoped>
.links { display:grid; gap:.45rem; color:var(--blue) }
strong,.picker,.linked { display:flex; gap:.45rem; align-items:center }
input,select { min-width:0; padding:.35rem; background:white; border:1px solid #b3bcc6; color:#252d37 }
input,.target { flex:1 }
.results,.linked { border:1px solid var(--line); border-radius:var(--radius) }
.results { max-height:12rem; overflow:auto }
button,.results p { padding:.4rem; overflow-wrap:anywhere; text-align:left }
.results button { display:block; width:100% }
button:hover { background:var(--hover) }
.linked { padding:.25rem .55rem; background:var(--subtle) }
.target { text-decoration:underline; text-underline-offset:2px }
small,.linked span { color:#53606e }
</style>
