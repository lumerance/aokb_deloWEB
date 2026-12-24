<script setup lang="ts">
import type { readWord } from '../files'
defineProps<{blocks:ReturnType<typeof readWord>[number]}>()
</script>
<template>
      <article>
        <template v-for="(block,i) of blocks" :key="i">
          <img v-if="'picture' in block" :src="block.picture" alt="Изображение документа" />
          <table v-else-if="'rows' in block">
            <tbody><tr v-for="(row,j) in block.rows" :key="j"><td v-for="(cell,k) in row" :key="k">{{ cell }}</td></tr></tbody>
          </table>
          <p v-else :class="{center:block.center, bold:block.bold}">{{ block.text }}</p>
        </template>
      </article>
</template>
<style scoped>
article { white-space:pre-wrap; overflow-wrap:anywhere }
p { margin-bottom:1.1em }
img { display:block; max-width:100%; margin:.5em auto }
table { font:inherit; margin-bottom:1em }
tr:nth-child(odd) { background:white }
td { border:1px solid #333; padding:.35em }
.center { text-align:center }
.bold { font-weight:bold }
</style>
