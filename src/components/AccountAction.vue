<script setup lang="ts">
import {computed, onMounted, reactive, ref} from 'vue'
import {accounts,admin,me,connected,request,online,persist,errorText,updateUser,type Account} from '../users'
import {allDocuments} from '../documents'
import {listGroups,permissions,savePermissions} from '../catalog'
import {recordEvent} from '../audit'
import Modal from './Modal.vue'

const titles={edit:'Профиль сотрудника',block:'Состояние учётной записи',remove:'Удаление пользователя',
  reset:'Сброс пароля',permissions:'Права регистрации'}
const props=defineProps<{user:Account; action:keyof typeof titles}>()
const emit=defineEmits<{close:[]; saved:[]}>()
const profile=reactive({full_name:props.user.full_name,position:props.user.position??'',department:props.user.department??''})
const busy=ref(false)
const error=ref('')
const names=ref<string[]>([])
const selected=ref<string[]>([])
const ready=ref(false)
const password=ref('')
const repeat=ref('')
const linked=computed(()=>allDocuments.value.some(r=>r.assignee_id===props.user.id ||
  r.incoming?.recipients.includes(props.user.id) || r.incoming?.instructions.some(t=>t.executors.includes(props.user.id)) ||
  r.draftReviewers?.includes(props.user.id) || [r,...r.previous??[]].some(v=>v.flow?.steps.some(s=>s.user_id===props.user.id))))
const self=computed(()=>me.value?.id===props.user.id)
const allowed=computed(()=>admin.value && !busy.value && (
  props.action==='edit' ? (!online || connected.value) && !!profile.full_name :
  !self.value && (props.action==='block' || (props.action==='remove' && (!online || connected.value) && !linked.value) ||
    (props.action==='reset' && connected.value) || (props.action==='permissions' && ready.value))))
async function load() {
  if (props.action!=='permissions') return
  busy.value=true
  error.value=''
  try {
    const groups=await listGroups(true)
    selected.value=await permissions(props.user,groups)
    names.value=[...new Set([...groups.map(g=>g.name),...selected.value])]
    ready.value=true
  } catch(e) { error.value=errorText(e) }
  finally { busy.value=false }
}
onMounted(load)
async function submit() {
  if (!allowed.value) return
  busy.value=true
  error.value=''
  try {
    const url='/admin/users/'+encodeURIComponent(props.user.id)
    if (connected.value && props.action==='reset') {
      if (password.value!==repeat.value) throw Error('Пароли не совпадают')
      await request(url+'/password','POST',{new_password:password.value})
    } else if (connected.value && props.action==='edit') {
      await request(url,'PATCH',profile)
      if (self.value) Object.assign(me.value!,profile)
    } else if (connected.value && props.action==='remove') await request(url,'DELETE')
    else if (props.action==='block') await updateUser(props.user,{active:!props.user.active})
    else if (props.action==='permissions') await savePermissions(props.user,selected.value)
    else if (props.action==='edit' && !online) {
      Object.assign(props.user,profile)
      persist()
    } else if (props.action==='remove' && (!online || connected.value) && !linked.value) {
      accounts.value=accounts.value.filter(a=>a.id!==props.user.id)
      persist()
    } else return
    recordEvent(props.action==='permissions'?'permissions':'user')
    emit('saved')
  } catch(e) { error.value=errorText(e) }
  finally { busy.value=false }
}
</script>
<template>
  <Modal :title="titles[action]" @close="!busy && emit('close')">
    <form @submit.prevent="submit">
      <p><b>{{user.full_name}}</b> · {{user.username}}</p>
      <template v-if="action==='edit'">
        <fieldset :disabled="(online && !connected) || busy">
          <label class="field">ФИО<input v-model.trim="profile.full_name" required maxlength="200"></label>
          <label class="field">Должность<input v-model.trim="profile.position" maxlength="160"></label>
          <label class="field">Подразделение<input v-model.trim="profile.department" maxlength="160"></label>
        </fieldset>
        <p v-if="online && !connected">API позволяет изменить только роль и активность. Профиль открыт для чтения.</p>
      </template>
      <template v-else-if="action==='permissions'">
        <p>Группы документов, доступные сотруднику для регистрации. Для создания проектов нужна роль администратора или делопроизводителя.</p>
        <p v-if="busy">Загрузка…</p>
        <div class="rights">
          <label v-for="name in names" :key="name"><input type="checkbox" v-model="selected" :value="name" :disabled="busy"> {{name}}</label>
        </div>
        <p v-if="ready && !selected.length">Ни одна группа не разрешена.</p>
      </template>
      <p v-else-if="action==='block'">{{user.active?'Заблокировать доступ сотрудника? Его решения останутся в истории.':'Восстановить доступ сотрудника?'}}</p>
      <template v-else-if="action==='remove'">
        <p v-if="online && !connected">В текущем API удаление не предусмотрено. Для прекращения доступа заблокируйте учётную запись.</p>
        <p v-else-if="linked">Сотрудник связан с документами. Сохраните историю, заблокировав учётную запись вместо удаления.</p>
        <p v-else-if="connected">Удалить учётную запись? Отменить удаление нельзя.</p>
        <p v-else>Удалить эту демонстрационную запись из браузера? Отменить удаление нельзя.</p>
      </template>
      <template v-else-if="action==='reset'">
        <p v-if="!connected">Сброс пароля другого сотрудника недоступен. В API предусмотрена только смена собственного пароля. Деморежим пароли не хранит.</p>
        <p v-else>Минимум 12 символов. Сеансы сотрудника будут завершены.</p>
        <fieldset :disabled="!connected || busy">
          <label class="field">Новый пароль<input v-model="password" required minlength="12" maxlength="256" type="password" autocomplete="new-password"></label>
          <label class="field">Подтверждение<input v-model="repeat" required maxlength="256" type="password" autocomplete="new-password"></label>
        </fieldset>
      </template>
      <p v-if="error" role="alert">{{error}} <button v-if="action==='permissions' && !ready" type="button" class="action" @click="load">Повторить</button></p>
      <div class="actions">
        <button type="button" class="action" :disabled="busy" @click="emit('close')">Отмена</button>
        <button class="action" :disabled="!allowed">{{action==='block'?(user.active?'Заблокировать':'Активировать'):action==='remove'?'Удалить':action==='reset'?'Сбросить пароль':'Сохранить'}}</button>
      </div>
    </form>
  </Modal>
</template>
<style scoped>
form { width:42rem; padding:1.2rem; overflow-wrap:anywhere }
p { margin-bottom:.9rem; line-height:1.4 }
fieldset { border:0; margin:0; padding:0 }
.actions { margin-top:1rem }
.rights { max-height:40vh; overflow:auto }
.rights label { display:block; padding:.3rem }
</style>
