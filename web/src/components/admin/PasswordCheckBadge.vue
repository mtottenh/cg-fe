<template>
  <v-chip
    v-if="badge"
    :size="size"
    :variant="badge.variant"
    :color="badge.color"
    :prepend-icon="badge.icon"
    :class="{ 'text-medium-emphasis': badge.state === 'unsupported' }"
    :title="badge.tooltip"
    :data-state="badge.state"
    data-testid="password-check-badge"
  >
    {{ badge.label }}
  </v-chip>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { passwordCheckBadge, type PasswordCheck } from '@/utils/passwordCheck'

/**
 * The portal's verdict on the live `sv_password` (ok / mismatch / unknown /
 * agent too old), with the explanation as its tooltip. Renders nothing when
 * no reservation holds the server.
 */
const props = withDefaults(
  defineProps<{
    check: PasswordCheck | null | undefined
    size?: 'x-small' | 'small' | 'default'
  }>(),
  { size: 'small' },
)

const badge = computed(() => passwordCheckBadge(props.check))
</script>
