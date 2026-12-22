// Roda na linha de áudio do navegador e repassa o som cru do microfone à página.
registerProcessor("captura", class extends AudioWorkletProcessor {
  process(entradas) {
    const canal = entradas[0]?.[0];
    if (canal) this.port.postMessage(canal.slice());
    return true;
  }
});
