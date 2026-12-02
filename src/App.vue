<script setup lang="ts">
import { watch } from 'vue'
import { RouterView, useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import AppUpdateNotice from '@/components/AppUpdateNotice.vue'
const auth = useAuthStore()
const router = useRouter()
watch(
  () => auth.authorized,
  (allowed) => {
    if (!allowed && router.currentRoute.value.meta.requiresAuth)
      void router.replace({ name: 'login' })
  },
)
</script>
<template><AppUpdateNotice /><RouterView /></template>
