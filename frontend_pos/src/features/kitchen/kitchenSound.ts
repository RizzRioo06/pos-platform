export function createKitchenAudio() {
  const Audio =
    window.AudioContext ||
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Audio) throw new Error("Audio is unavailable in this browser.");
  return new Audio();
}

export function playKitchenChime(context: AudioContext) {
  if (context.state !== "running") return false;
  for (const [index, frequency] of [880, 1046].entries()) {
    const start = context.currentTime + index * 0.28;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(0.18, start + 0.02);
    gain.gain.setValueAtTime(0.18, start + 0.17);
    gain.gain.linearRampToValueAtTime(0, start + 0.24);
    oscillator.onended = () => {
      oscillator.disconnect();
      gain.disconnect();
    };
    oscillator.start(start);
    oscillator.stop(start + 0.25);
  }
  return true;
}
