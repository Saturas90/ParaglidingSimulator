// One device, separate volume, mute and decoding state for each channel.
// Only enable() opens the device, on a gesture. An asynchronous load never
// starts playback by itself, even if it finishes after pause or restart.
let device: AudioContext | undefined;

export function decode(context: AudioContext, url: string) {
  const bytes = Uint8Array.from(atob(url.split(",")[1]), (c) =>
    c.charCodeAt(0),
  );
  return context.decodeAudioData(bytes.buffer);
}

export abstract class SoundChannel<T> {
  protected context?: AudioContext;
  protected sample?: T;
  private loading?: Promise<T>;
  private muted = false;
  unavailable = false;

  constructor(private level: number) {}
  protected abstract load(context: AudioContext): Promise<T>;
  abstract stop(): void;

  get volume() {
    return this.muted ? 0 : this.level;
  }

  set volume(value: number) {
    this.muted = value === 0;
    if (!this.muted) this.level = value;
    this.stop();
  }

  toggle() {
    this.volume = this.muted ? this.level : 0;
  }

  async enable() {
    if (this.muted) return;
    try {
      const context = (device ??= new AudioContext());
      this.context = context;
      if (context.state !== "running") await context.resume();
      this.sample ??= await (this.loading ??= this.load(context));
      this.unavailable = false;
    } catch {
      this.loading = undefined;
      this.unavailable = true;
    }
  }
}
