<script setup lang="ts">
import { nextTick, ref } from 'vue'
import { ArrowRight, CircleHelp, Eye, EyeOff, LoaderCircle, LockKeyhole, UserRound } from '@lucide/vue'
import { ApiError, login, clearSession, me, errorText } from '../users'
import { loadDocuments } from '../server'

const username = ref('')
const password = ref('')
const error = ref('')
const busy = ref(false)
const revealed = ref(false)
const help = ref(false)
const capsLock = ref(false)
const passwordField = ref<HTMLInputElement>()

function checkCapsLock(event: KeyboardEvent) {
  capsLock.value = event.getModifierState('CapsLock')
}

async function submit() {
  if (busy.value) return
  error.value = ''
  help.value = revealed.value = false
  busy.value = true
  try {
    const current = await login(username.value, password.value)
    await loadDocuments(current)
    me.value = current
    await nextTick()
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      document.getElementById('app')?.animate?.([
        { transform:'translateX(-42px)', opacity:0 },
        { transform:'translateX(0)', opacity:1 },
      ], {duration:280, easing:'cubic-bezier(.2,.8,.2,1)'})
    }
  } catch (e) {
    clearSession()
    error.value = e instanceof TypeError ? 'Сервер недоступен. Проверьте подключение и повторите вход.' : errorText(e)
    if (e instanceof ApiError && e.status === 401) passwordField.value?.focus()
  } finally {
    busy.value = false
    password.value = ''
  }
}
</script>

<template>
  <main class="login-page">
    <div class="identity">
      <img class="wordmark" src="/delo-aokb.svg#inverse" alt="ДелоАОКБ" width="506" height="102">
      <p>Система электронного<br>документооборота</p>
    </div>

    <div class="entry">
      <form aria-labelledby="login-title" :aria-busy="busy" @submit.prevent="submit">
        <h1 id="login-title">Вход в систему</h1>
        <p class="hospital">Амурская областная клиническая больница</p>

        <label for="login-name">Логин</label>
        <div class="input-box">
          <UserRound :size="21" aria-hidden="true"/>
          <input id="login-name" v-model.trim="username" name="username" autocomplete="username"
            placeholder="Введите логин" required maxlength="80" :readonly="busy"
            autocapitalize="none" spellcheck="false" @input="error = ''">
        </div>

        <label for="login-secret">Пароль</label>
        <div class="input-box">
          <LockKeyhole :size="20" aria-hidden="true"/>
          <input id="login-secret" ref="passwordField" v-model="password" name="password"
            :type="revealed ? 'text' : 'password'" autocomplete="current-password"
            placeholder="Введите пароль" required maxlength="256" :readonly="busy"
            @keydown="checkCapsLock" @keyup="checkCapsLock" @blur="capsLock = false" @input="error = ''">
          <button type="button" class="reveal" :disabled="busy" @click="revealed = !revealed"
            :aria-label="revealed ? 'Скрыть пароль' : 'Показать пароль'">
            <EyeOff v-if="revealed" :size="21" aria-hidden="true"/>
            <Eye v-else :size="21" aria-hidden="true"/>
          </button>
        </div>
        <p v-if="error" role="alert">{{ error }}</p>
        <p v-else-if="capsLock" role="status">Включён Caps Lock</p>

        <button class="sign-in" :disabled="busy">
          <template v-if="busy">Вход… <LoaderCircle class="spinner" :size="21" aria-hidden="true"/></template>
          <template v-else>Войти <ArrowRight :size="21" aria-hidden="true"/></template>
        </button>
        <button type="button" class="help" :aria-expanded="help" aria-controls="login-help" @click="help = !help">
          <CircleHelp :size="18" aria-hidden="true"/> Не удаётся войти?
        </button>
        <p id="login-help" v-show="help">
          Проверьте раскладку клавиатуры и Caps Lock. Если забыли пароль или ещё не получили доступ, обратитесь к администратору ДелоАОКБ.
        </p>
      </form>
    </div>
  </main>
</template>

<style scoped>
@font-face {
  font-family: Montserrat;
  font-weight: 100 900;
  font-display: swap;
  src: url('@fontsource-variable/montserrat/files/montserrat-latin-wght-normal.woff2') format('woff2');
}
@font-face {
  font-family: Montserrat;
  font-weight: 100 900;
  font-display: swap;
  src: url('@fontsource-variable/montserrat/files/montserrat-cyrillic-wght-normal.woff2') format('woff2');
  unicode-range: U+0301, U+0400-045F, U+0490-0491, U+04B0-04B1, U+2116;
}
:global(body:has(.login-page)) { min-width: 0 }
.login-page {
  --slate: #30414f;
  --orange: #f36f21;
  display: grid;
  grid-template-columns: 53fr 47fr;
  min-height: 100vh;
  min-height: 100dvh;
  background: white;
  font: 500 16px/1.5 Montserrat, Arial, sans-serif;
  color: var(--slate);
}
.identity {
  background: var(--slate) url('../login-illustration.webp') no-repeat center 20% / cover;
  padding: clamp(42px, 8.6vh, 110px) 5.3vw;
  color: #fff;
}
.wordmark {
  display: block;
  width: clamp(215px, 19.5vw, 350px);
  height: auto;
}
.identity p {
  margin-top: clamp(22px, 3.2vh, 38px);
  font-size: clamp(24px, 2.15vw, 42px);
  line-height: 1.26;
  font-weight: 450;
  letter-spacing: -.025em;
}
.entry {
  padding: 48px clamp(36px, 5vw, 110px);
  display: grid;
  place-items: center;
  min-width: 0;
}
form { width: min(100%, 420px); min-width: 0 }
h1 { font-size: clamp(30px, 2.65vw, 39px); font-weight: 700; line-height: 1.2; letter-spacing: -.035em }
.hospital { margin: 12px 0 42px; color: #667580; text-wrap: balance; font-size: 15px; font-weight: 450 }
label { display: block; margin: 24px 0 9px; font-size: 15px; font-weight: 600 }
.input-box {
  display: flex;
  align-items: center;
  height: 56px;
  padding-left: 17px;
  border-radius: 10px;
  border: 1px solid #cbd3d9;
  color: #74838e;
  transition: border-color .15s, box-shadow .15s;
}
.input-box:hover { border-color: #94a4b0 }
.input-box:focus-within { border-color: var(--orange); box-shadow: 0 0 0 3px #f36f211b }
.input-box > svg { flex: none; stroke-width: 1.7 }
.input-box input {
  outline: none;
  border: none;
  background: none;
  height: 100%;
  width: 100%;
  min-width: 0;
  padding: 0 13px;
  color: var(--slate);
}
input::placeholder { font-size: 15px; color: #687883; font-weight: 400; opacity: 1 }
button { display: flex; justify-content: center; align-items: center; border-radius: 8px }
button:focus-visible { outline: 3px solid var(--slate); outline-offset: 3px }
.reveal { flex: 0 0 52px; height: 44px; margin-right: 2px }
.reveal svg { stroke-width: 1.7 }
.reveal:hover { color: var(--slate) }
.sign-in {
  width: 100%;
  margin-top: 32px;
  min-height: 56px;
  gap: 12px;
  background: #ef691c; /* Slightly deeper orange for 3:1 contrast with the large white label. */
  color: #fff;
  border-radius: 10px;
  font-size: 19px;
  font-weight: 700;
  transition: background-color .15s;
}
.sign-in:hover:enabled { background: #dd5b10 }
.sign-in:active:enabled { background: #c24e0b }
.sign-in:disabled { cursor: progress; opacity: .8 }
.help { gap: 8px; margin: 22px auto 0; min-height: 40px; font-size: 14px; color: #566a79 }
.help:hover, .help[aria-expanded=true] { color: var(--slate); text-decoration: underline; text-underline-offset: 4px }
#login-help { padding: 14px 16px; background: #f3f5f6; border-radius: 10px; font-size: 14px; margin-top: 10px }
[role=alert], [role=status] { padding: 0; margin-top: 10px; font-size: 14px }
[role=status] { color: #914107 }
@media (prefers-reduced-motion:no-preference) {
  .spinner { animation: turn .9s linear infinite }
  @keyframes turn { to { transform: rotate(360deg) } }
}
@media (max-width: 1000px) {
  .login-page { grid-template-columns: 46fr 54fr }
  .identity { padding-inline: 4vw }
}
@media (max-width: 740px) {
  .login-page { display: flex; flex-direction: column }
  .identity {
    padding: clamp(20px, 3.5vh, 36px) max(24px, calc(50% - 210px));
    min-height: clamp(140px, 27vh, 260px);
    background-position: center 39%;
  }
  .wordmark { width: 192px }
  .identity p { display: none }
  .entry { padding: 42px 24px 28px }
  .hospital { margin: 9px 0 30px }
  label { margin-top: 20px }
  .sign-in { margin-top: 26px }
  .help { margin-top: 14px }
}
</style>
