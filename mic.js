chrome.storage.local.get({ out: 'English' }).then(({ out }) => {
  const text = {
    English: ['Press "Allow" for the mic', 'Done! Close this tab and tap the mic again.', 'Mic blocked. Allow it from the icon in the address bar.'],
    Tanglish: ['Mic permission-ku "Allow" azhuthunga', 'Done! Indha tab-a close pannitu mic-a marubadi azhuthunga.', 'Mic blocked. Address bar icon-la Allow pannunga.'],
    Tamil: ['Mic அனுமதிக்கு "Allow" அழுத்துங்கள்', 'முடிந்தது! இந்த tab-ஐ மூடிவிட்டு mic-ஐ மீண்டும் அழுத்துங்கள்.', 'Mic தடுக்கப்பட்டுள்ளது. Address bar icon-ல் Allow செய்யுங்கள்.']
  }[out];
  msg.textContent = text[0];
  navigator.mediaDevices.getUserMedia({ audio: true })
    .then(s => { s.getTracks().forEach(track => track.stop()); msg.textContent = text[1]; })
    .catch(() => { msg.textContent = text[2]; });
});
