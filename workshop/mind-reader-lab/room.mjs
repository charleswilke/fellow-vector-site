import { randomBytes, randomInt } from 'node:crypto';

const words = `
  ANALOG ARCADE AUDIO AMBER ALBUM ANTENNA AMP APOLLO ASTRO ATLAS ARCHIVE
  BEACON BINARY BEEP BEAT BUTTON BAND BASS BEAM BLAZE BRASS BRONZE
  CAMERA CABLE CASSETTE CHANNEL CHORD CLICK CINEMA CIPHER CLOCK CLOUD
  COIL COLOR COMET CONSOLE COPPER CRYSTAL CURSOR CIRCUIT CHROME CARBON
  DIAL DIGITAL DISCO DISK DOT DRUM DUET DUST DASH DIODE DRIVE DISPLAY
  ECHO ELECTRIC EJECT ENGINE EMBER EDGE ERASE FADE FLASH FILM FRAME FOCUS
  FADER FLUX FOG FUSION FREQUENCY FIBER GAIN GOLD GLASS GLOW GROOVE GRID
  HALO HARMONY HERTZ HUM INPUT INDEX INK IRIS JAZZ JUKEBOX JET JINGLE
  KNOB KEY LAMP LASER LIGHT LOOP LENS LINE LOGIC LUNAR LEVEL LABEL
  MAGNET MIXER MONO METER MOTION MEMORY MIRROR MUSIC MOTOR MUTE MICRO
  NEEDLE NEON NOTE NOISE NOVA ORBIT OPTIC ORANGE OUTPUT OSCAR ORGAN
  PANEL PAUSE PLAY PIXEL PLASMA PRINT PULSE POWER PHOTO PILOT PRISM
  QUARTZ QUIET RADIO RADAR REEL RECORD REPLAY REWIND RIBBON RING RELAY
  SIGNAL SOUND STATIC STUDIO SWITCH STEREO SYNTH SCAN SLIDE SPACE SPARK
  TAPE TRACK TUNER TUBE TONE TURBO TEMPO TIMER TOWER TREBLE TYPE
  VECTOR VIDEO VINYL VOLUME VOICE VALVE WAVE WIRE WHEEL ZOOM
`.trim().split(/\s+/);

const ticketLifetime = 120_000;
const scanGrace = 20_000;

export class Room {
  id = randomBytes(16).toString('base64url');
  expiresAt = Date.now() + 75 * 60_000;
  rounds = new Set();
  members = new Map();
  paused = false;
  locked = false;
  showUntil = 0;
  failures = [];

  constructor(lastWord) {
    this.word = lastWord;
    this.unlock();
  }

  // Hosted passes are recorded separately so heartbeats don't rewrite the room.
  snapshot() {
    const { members, rounds, ...state } = this;
    return { ...state, rounds: [...rounds] };
  }

  static restore(state) {
    return Object.assign(Object.create(Room.prototype), state, {
      rounds: new Set(state.rounds), members: new Map(),
    });
  }

  unlock() {
    this.locked = false;
    const lastWord = this.word;
    do {
      this.word = words[randomInt(words.length)];
    } while (this.word === lastWord);
    this.failures = [];
    this.rotate();
  }

  lock() {
    this.locked = true;
    this.showUntil = 0;
    this.ticket = this.previous = null;
  }

  rotate(now = Date.now()) {
    this.previous = this.ticket;
    this.ticket = { token: randomBytes(16).toString('base64url'), expiresAt: now + ticketLifetime };
  }

  currentTicket(now = Date.now()) {
    if (this.locked) return null;
    if (now >= this.ticket.expiresAt) this.rotate(now);
    return this.ticket;
  }

  acceptsTicket(token, now = Date.now()) {
    const current = this.currentTicket(now);
    if (!current || typeof token !== 'string') return false;
    return token === current.token ||
      (token === this.previous?.token && now < this.previous.expiresAt + scanGrace);
  }

  // Limit failed word guesses across the room. Scans stay available on shared Wi-Fi.
  checkWord(word, now = Date.now(), requireRevealAfterLimit = false) {
    if (this.locked) return false;
    if (!requireRevealAfterLimit) this.failures = this.failures.filter(time => now - time < 60_000);
    if (this.failures.length >= 5) return 'limited';
    if (typeof word === 'string' && word.trim().toUpperCase() === this.word) return true;
    this.failures.push(now);
    return false;
  }

  admit() {
    const pass = randomBytes(32).toString('base64url');
    this.members.set(pass, Date.now());
    return pass;
  }

  present(pass, now = Date.now()) {
    if (!this.members.has(pass)) return false;
    this.members.set(pass, now);
    return true;
  }

  connected(now = Date.now()) {
    let count = 0;
    for (const seen of this.members.values()) if (now - seen < 20_000) count++;
    return count;
  }
}
