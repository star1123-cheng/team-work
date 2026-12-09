const frequency = (note) => 440 * 2 ** ((note - 69) / 12);

// 陣列內為 MIDI 音高。每個場景每輪八小節，使用各自的和弦與節奏。
export const tracks = {
  login: {
    bpm: 90, wave: 'sine', pattern: [0, 2, 1, 3, 2, 1, 3, 1], drums: 'soft',
    chords: [[57, 60, 64, 71], [53, 57, 60, 64], [55, 59, 62, 69], [52, 55, 59, 62],
      [57, 60, 64, 69], [53, 57, 62, 65], [50, 55, 59, 64], [52, 56, 59, 64]],
  },
  base: {
    bpm: 110, wave: 'triangle', pattern: [0, 1, 2, 1, 3, 2, 1, 2], drums: 'adventure',
    chords: [[60, 64, 67, 74], [55, 59, 62, 69], [57, 60, 64, 72], [53, 57, 60, 67],
      [60, 64, 67, 71], [52, 55, 59, 67], [53, 57, 62, 69], [55, 59, 62, 67]],
  },
  workshop: {
    bpm: 100, wave: 'triangle', pattern: [2, 0, 1, 0, 2, 3, 1, 0], drums: 'mechanical',
    chords: [[55, 59, 62, 66], [52, 55, 59, 62], [48, 52, 55, 62], [50, 54, 57, 64],
      [55, 59, 62, 69], [52, 55, 59, 66], [48, 52, 57, 64], [50, 54, 57, 62]],
  },
  collection: {
    bpm: 85, wave: 'sine', pattern: [2, -1, 3, 1, -1, 0, 2, -1], drums: 'quiet',
    chords: [[53, 57, 60, 64], [55, 58, 62, 65], [57, 60, 64, 67], [52, 55, 59, 62],
      [53, 57, 60, 67], [50, 53, 57, 64], [55, 59, 62, 69], [48, 52, 55, 62]],
  },
  battle: {
    bpm: 140, wave: 'square', pattern: [0, 0, 2, 1, 3, 0, 2, 1], drums: 'arena',
    chords: [[57, 60, 64, 67], [53, 57, 60, 69], [55, 58, 62, 67], [52, 56, 59, 64],
      [57, 60, 64, 69], [50, 53, 57, 65], [53, 57, 60, 65], [52, 56, 59, 67]],
  },
};

// [時間、長度、音高或滑音、音色、強度、濾波（Hz）]
const cues = {
  click: [[0, .085, [76, 72], 'triangle', .16], [.014, .055, null, 'noise', .045, 1700]],
  page: [[0, .115, [60, 67], 'sine', .19], [.058, .17, 72, 'triangle', .13]],
  back: [[0, .13, 72, 'triangle', .12], [.066, .17, 64, 'sine', .16]],
  loginOk: [[0, .19, 64], [.08, .2, 67], [.155, .27, 72]],
  loginError: [[0, .18, 62, 'sine', .2], [.085, .23, 58, 'triangle', .16]],
  skin: [[0, .14, [61, 74], 'triangle', .16], [.027, .085, null, 'noise', .06, 1250]],
  equip: [[0, .15, 67], [.075, .21, 71], [.15, .32, 76, 'sine', .23]],
  skill: [[0, .12, [48, 58], 'triangle', .2], [.04, .155, 69, 'sine', .18]],
  skillLaunch: [[0, .15, [53, 76], 'triangle', .15], [.055, .19, [71, 83], 'sine', .16]],
  skillReward: [[0, .17, 67], [.10, .22, 72], [.21, .26, 76, 'sine', .17]],
  skillRewardRare: [[0, .28, 60, 'triangle', .14], [.15, .24, 67], [.26, .29, 72],
    [.40, .37, 79, 'sine', .20], [.53, .39, 84, 'sine', .14]],
  unlock: [[0, .18, 67], [.09, .19, 72], [.18, .19, 76], [.25, .36, 79]],
  turn: [[0, .12, 65, 'triangle', .16], [.07, .16, 70, 'sine', .22]],
  countdown: [[0, .12, 74, 'sine', .19], [.018, .09, 67, 'triangle', .052]],
  lightningCharge: [[0, .38, [48, 74], 'triangle', .25, 1850], [.06, .31, [55, 79], 'sine', .10]],
  lightningLaunch: [[0, .16, [88, 54], 'sawtooth', .18, 2100], [0, .14, null, 'noise', .17, 2200]],
  lightningHit: [[0, .13, [66, 44], 'triangle', .28], [.012, .11, null, 'noise', .21, 1350]],
  impactCharge: [[0, .37, [38, 57], 'sine', .32], [.1, .25, [50, 66], 'triangle', .14, 830]],
  impactLaunch: [[0, .23, [67, 48], 'triangle', .27], [.025, .18, null, 'noise', .12, 980]],
  impactHit: [[0, .25, [53, 34], 'sine', .38], [0, .23, null, 'noise', .21, 610], [.026, .19, [73, 56], 'triangle', .17]],
  shield: [[0, .27, [54, 74], 'sine', .24], [.06, .29, 81, 'triangle', .14]],
  shieldContact: [[0, .16, 67, 'triangle', .19], [.015, .16, 78, 'sine', .17]],
  shieldRelease: [[0, .22, [73, 58], 'sine', .15], [.05, .17, null, 'noise', .044, 830]],
  correct: [[0, .21, 72], [.064, .23, 76], [.13, .24, 79], [.2, .34, 84, 'sine', .24]],
  wrong: [[0, .18, 65, 'sine', .17], [.08, .22, 62, 'triangle', .13]],
  hurt: [[0, .16, [64, 49], 'triangle', .17], [.02, .12, null, 'noise', .09, 1050]],
};

const resultPhrases = {
  victory: [[0, 72], [.19, 76], [.38, 79], [.61, 84, 1.7], [1.03, 83], [1.26, 84, 1.25]],
  defeat: [[0, 52], [.26, 55], [.53, 59], [.84, 60], [1.11, 64], [1.45, 67, 1.25]],
  draw: [[0, 62], [.22, 69], [.5, 66], [.75, 71], [1.04, 69], [1.3, 74, 1.15]],
};

export function createSynth(context) {
  let noise;

  function sourceFor(note, wave, end, time) {
    if (note !== null) {
      const source = context.createOscillator();
      source.type = wave;
      const [start, finish] = Array.isArray(note) ? note : [note, note];
      source.frequency.setValueAtTime(frequency(start), time);
      source.frequency.exponentialRampToValueAtTime(frequency(finish), end);
      return source;
    }
    if (!noise) {
      noise = context.createBuffer(1, Math.ceil(context.sampleRate * .42), context.sampleRate);
      const samples = noise.getChannelData(0);
      let seed = 92341;
      for (let index = 0; index < samples.length; index += 1) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        samples[index] = seed / 2147483648 - 1;
      }
    }
    const source = context.createBufferSource();
    source.buffer = noise;
    return source;
  }

  function voice(group, time, length, note, wave = 'triangle', level = .22, cutoff = 2350, attack = .022) {
    const end = time + length;
    const source = sourceFor(note, wave, end, time);
    const envelope = context.createGain();
    const filter = context.createBiquadFilter();
    filter.type = note === null ? 'bandpass' : 'lowpass';
    filter.frequency.value = cutoff;
    filter.Q.value = .65;
    envelope.gain.setValueAtTime(.0001, time);
    envelope.gain.exponentialRampToValueAtTime(level, time + Math.min(attack, length * .23));
    envelope.gain.exponentialRampToValueAtTime(.0001, end);
    source.connect(filter);
    filter.connect(envelope);
    envelope.connect(group.output);
    function release(notify = true) {
      if (!group.sources.delete(source)) return;
      source.onended = null;
      source.disconnect();
      filter.disconnect();
      envelope.disconnect();
      if (notify && !group.sources.size) group.onIdle?.();
    }
    group.sources.set(source, release);
    source.onended = () => release();
    source.start(time);
    source.stop(end + .012);
  }

  return {
    cue(group, name, now) {
      if (resultPhrases[name]) {
        const phrase = resultPhrases[name];
        for (const [offset, note, length = .35] of phrase) {
          voice(group, now + offset, length, note, 'triangle', .21, 2150, .036);
          voice(group, now + offset + .038, Math.min(length, .62), note + 12, 'sine', .055, 3100);
        }
        const root = phrase[0][1] - 24;
        for (const note of [root, root + 7, root + 12]) voice(group, now + .36, 2.35, note, 'sine', .095, 920, .21);
        return;
      }
      for (const [offset, length, note, wave, level, cutoff] of cues[name] ?? []) {
        voice(group, now + offset, length, note, wave, level, cutoff);
      }
    },
    step(group, track, index, time) {
      const step = index % 8;
      const chord = track.chords[Math.floor(index / 8) % track.chords.length];
      const beat = 60 / track.bpm;
      const note = track.pattern[step];
      if (!step) {
        for (const pitch of chord.slice(0, 3)) voice(group, time, beat * 3.92, pitch - 12, 'sine', .048, 850, .18);
      }
      if (note !== -1) {
        const pitch = chord[note] + 12;
        voice(group, time, beat * (track.drums === 'quiet' ? 1.28 : .44), pitch,
          track.wave, track.wave === 'square' ? .035 : .067, track.wave === 'square' ? 1650 : 2500);
        if (step === 0 || step === 6) voice(group, time + .025, beat * .9, pitch + 7, 'sine', .023);
      }
      if (track.drums === 'quiet') return;
      if (step === 0 || step === 4 || (track.drums === 'arena' && step === 7)) {
        voice(group, time, beat * .7, chord[step === 4 ? 2 : 0] - 24, 'triangle', .115, 540);
        if (track.drums !== 'soft') voice(group, time, .14, [55, 36], 'sine', .14, 510);
      }
      if (step === 2 || step === 6) voice(group, time, .085, null, 'noise', .075, track.drums === 'mechanical' ? 1700 : 1150);
      if (track.drums === 'arena' && step % 2) voice(group, time, .045, null, 'noise', .03, 3300);
    },
  };
}
