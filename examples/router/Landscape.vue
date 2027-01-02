<script setup>
const props = defineProps({ kind: String })
</script>

<template>
  <div class="w-[172px] h-[123px] md:w-[210px] md:h-[150px]">
    <svg class="w-full h-full" v-if="props.kind === 'ridge'" width="210" height="150" viewBox="0 0 210 150">
      <rect width="210" height="150" rx="10" fill="#ffdda5" />
      <circle cx="149" cy="48" r="30" fill="#fffbda" />
      <path d="M0 81 L26 57 L38 62 L58 42 L91 71 L103 66 L133 90 L187 55 L210 61 V128 H0 Z" fill="#ed995d" />
      <path d="M0 81 L33 74 L71 32 L118 85 L144 91 L167 80 L210 88 V140 H0 Z" fill="#b95936" />
      <path d="M71 32 L77 59 L96 92 L66 74 L46 86 Z" fill="#e6864b" />
      <path d="M0 80 L28 92 L61 88 L79 100 L117 110 L158 96 L210 78 V140 Q210 150 200 150 H10 Q0 150 0 140 Z" fill="#723f34" />
      <path d="M0 128 L44 112 L79 113 L119 126 L165 118 L210 99 V140 Q210 150 200 150 H10 Q0 150 0 140 Z" fill="#263e38" />
      <path d="M108 150 Q54 133 122 129 Q166 127 129 118 Q185 128 134 133 Q81 136 136 150 Z" fill="#e99f63" />
    </svg>
    <svg class="w-full h-full" v-else-if="props.kind === 'lake'" width="210" height="150" viewBox="0 0 210 150">
      <rect width="210" height="150" rx="10" fill="#bbdeda" />
      <circle cx="75" cy="45" r="24" fill="#fffce1" />
      <path d="M0 79 L47 50 L82 70 L145 22 L210 74 V100 H0 Z" fill="#699da4" />
      <path d="M102 55 L145 22 L182 52 L152 40 L143 47 L137 39 Z" fill="#fbf8de" />
      <path d="M0 58 L51 74 L105 82 L161 54 L210 67 V115 H0 Z" fill="#316577" />
      <path d="M0 88 H210 V140 Q210 150 200 150 H10 Q0 150 0 140 Z" fill="#60afb5" />
      <path d="M69 94 H100 M87 99 H146 M110 105 H127 M76 111 H100 M87 117 H120 M102 128 H143" stroke="#d6eddb" stroke-width="2" />
      <path d="M0 82 L66 100 L40 103 L0 99 Z M210 74 L165 91 L210 91 Z M210 112 L128 150 H200 Q210 150 210 140 Z" fill="#164558" />
      <path d="M0 110 L75 131 L102 150 H10 Q0 150 0 140 Z" fill="#193e43" />
    </svg>
    <svg class="w-full h-full" v-else width="210" height="150" viewBox="0 0 210 150">
      <rect width="210" height="150" rx="10" fill="#dbe4c4" />
      <circle cx="122" cy="44" r="25" fill="#fff2b0" />
      <path d="M0 68 Q35 40 77 63 T153 66 L210 35 V130 H0 Z" fill="#a2bc88" />
      <path d="M0 95 L76 73 L152 95 L210 57 V130 H0 Z" fill="#5e946f" />
      <path d="M0 107 Q62 86 122 97 L210 90 V140 Q210 150 200 150 H10 Q0 150 0 140 Z" fill="#34725b" />
      <path d="M92 150 Q158 122 104 116 Q73 111 120 98 Q88 110 112 112 Q180 121 132 150 Z" fill="#f3c87e" />
      <path d="M0 120 L25 62 L48 118 L61 99 L86 150 H10 Q0 150 0 140 Z M147 150 L170 108 L184 114 L210 87 V140 Q210 150 200 150 Z" fill="#154940" />
      <path d="M31 117 L55 28 L80 117 Z M156 108 L174 38 L193 108 Z M0 90 L14 45 L35 106 H0 Z" fill="#174c42" />
    </svg>
  </div>
</template>
