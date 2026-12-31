navigator.mediaDevices.getUserMedia({ audio: true })
  .then(s => { s.getTracks().forEach(t => t.stop()); msg.textContent = 'Done! இந்த tab-ஐ close பண்ணிட்டு mic-ஐ மறுபடியும் அழுத்துங்க.'; })
  .catch(() => { msg.textContent = 'Mic blocked. Address bar-ல உள்ள icon-ல Allow பண்ணுங்க.'; });
