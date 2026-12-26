<template>
  <main>
    <section>
      <header>
        <p>FLIGHT COMPUTER</p>
        <p>{{ uefi.clock }}</p>
      </header>
      <h1>{{ uefi.vendor }}</h1>
      <dl>
        <dt>Firmware</dt><dd>UEFI {{ uefi.version }}</dd>
        <dt>Display</dt><dd>{{ uefi.width }} × {{ uefi.height }}</dd>
        <dt>Free at launch</dt><dd>{{ uefi.memory }} MiB</dd>
        <dt>Pointer detected</dt><dd>{{ uefi.pointer ? 'Yes' : 'No' }}</dd>
        <dt>Mounted volumes</dt><dd>{{ uefi.volumes.length }}</dd>
      </dl>
      <button @click="uefi.exit()">← Back to departures</button>
    </section>
  </main>
</template>

<style>
main {
  background: #14283b; color: #f1f6ff;
  align-items: center; justify-content: center; padding: 24px;
}
section { width: 540px; gap: 20px; }
header { flex-direction: row; justify-content: space-between; color: #73f6cd; font-weight: bold; }
h1 { font-size: 32px; }
dl {
  display: grid; grid-template-columns: 1fr 1fr; gap: 16px;
  padding: 22px; border-radius: 12px; background: #1c364f;
}
dt { color: #adc5e0; }
dd { font-weight: bold; margin: 0; }
button {
  background: #73f6cd; color: #14283b; font-weight: bold;
  padding: 14px 20px; border-radius: 9px; border-width: 0; outline-color: #f1f6ff;
}
</style>
