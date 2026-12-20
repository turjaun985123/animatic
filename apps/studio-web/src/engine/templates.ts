import type { BangladeshiPresetId, CharacterNode, DialogueLine, TemplateId, SceneDocument, VisemeSetName } from './types';
import { generateVisemeTimeline } from './lipsync';

export function buildCharacterFromPreset(
  id: string,
  preset: BangladeshiPresetId,
  x: number,
  y: number,
  facing: 1 | -1 = 1
): CharacterNode {
  switch (preset) {
    case 'haripada-babu':
      return {
        id,
        name: 'Haripada Babu',
        role: 'Retired clerk',
        preset,
        x,
        y,
        height: 270,
        facing,
        emotion: 'happy',
        pitch: 104,
        colors: {
          skin: '#9b684b',
          shirt: '#f1e5c7',
          pants: '#394653',
          hair: '#77776d',
          mustache: '#77776d',
          shoe: '#332c28',
          line: '#332a28',
        },
        features: { outfit: 'kurta', hairStyle: 'side', mustache: true, glasses: true, ageLines: true },
        visible: true,
      };
    case 'ayesha':
      return {
        id,
        name: 'Ayesha',
        role: 'Teacher',
        preset,
        x,
        y,
        height: 282,
        facing,
        emotion: 'happy',
        pitch: 168,
        colors: {
          skin: '#a96e4b',
          shirt: '#157e80',
          accent: '#ffd166',
          pants: '#d4a45d',
          hair: '#29231f',
          shoe: '#49352b',
          line: '#2c2521',
        },
        features: { outfit: 'sari', hairStyle: 'side' },
        visible: true,
      };
    case 'rafi':
      return {
        id,
        name: 'Rafi',
        role: 'Student',
        preset,
        x,
        y,
        height: 256,
        facing,
        emotion: 'excited',
        pitch: 184,
        colors: {
          skin: '#b9784e',
          shirt: '#e79a31',
          pants: '#315d4b',
          hair: '#29231f',
          shoe: '#49352b',
          line: '#2c2521',
        },
        features: { outfit: 'shirt', hairStyle: 'tuft' },
        visible: true,
      };
    case 'nusrat':
      return {
        id,
        name: 'Nusrat',
        role: 'Young artist',
        preset,
        x,
        y,
        height: 224,
        facing,
        emotion: 'curious',
        pitch: 204,
        colors: {
          skin: '#bd805a',
          shirt: '#df735e',
          accent: '#ffd166',
          pants: '#496c93',
          hair: '#211d1d',
          shoe: '#49352b',
          line: '#2c2521',
        },
        features: { outfit: 'salwar', hairStyle: 'ponytail' },
        visible: true,
      };
  }
}

export function buildDialogueSequence(
  items: Array<{ id: string; characterId: string; text: string; lang: 'bn' | 'en'; emotion: DialogueLine['emotion']; gap?: number }>,
  visemeSet: VisemeSetName = 'vis9',
  initialOffset = 0.45
): { dialogue: DialogueLine[]; endTime: number } {
  let cursor = initialOffset;
  const dialogue: DialogueLine[] = items.map((item) => {
    const { events, duration } = generateVisemeTimeline(item.text, cursor, visemeSet);
    const line: DialogueLine = {
      id: item.id,
      characterId: item.characterId,
      text: item.text,
      start: Number(cursor.toFixed(2)),
      duration: Number(duration.toFixed(2)),
      lang: item.lang,
      emotion: item.emotion,
      events,
    };
    cursor += duration + (item.gap ?? 0.35);
    return line;
  });
  return { dialogue, endTime: Number(cursor.toFixed(2)) };
}

export function createTemplateScene(templateId: TemplateId, visemeSet: VisemeSetName = 'vis9'): SceneDocument {
  if (templateId === 'yamdoot-short') {
    const { dialogue, endTime } = buildDialogueSequence(
      [
        { id: 'd1', characterId: 'haripada', text: 'আপনার ফাইলটা ৩ নম্বর টেবিলে দিন।', lang: 'bn', emotion: 'neutral', gap: 0.4 },
        { id: 'd2', characterId: 'rafi', text: 'আমি কিন্তু যমদূত! আজই সময় শেষ!', lang: 'bn', emotion: 'angry', gap: 0.35 },
        { id: 'd3', characterId: 'haripada', text: 'লাঞ্চের পরে আসেন, সার্ভার ডাউন।', lang: 'bn', emotion: 'proud', gap: 0.45 },
      ],
      visemeSet,
      0.5
    );
    return {
      version: '3.0.0',
      templateId: 'yamdoot-short',
      name: 'yamdoot-vs-kerani',
      title: 'যমদূত বনাম সরকারি কেরানি',
      subtitle: 'Vertical Short · 1080×1920 · local Bangla formant',
      aspect: '9:16',
      width: 720,
      height: 1280,
      fps: 30,
      duration: Math.max(8.5, endTime + 0.8),
      seed: 108,
      backgroundTop: '#182436',
      backgroundBottom: '#433245',
      backdropKind: 'yamdoot-office',
      camera: { x: 360, y: 640, zoom: 1, rot: 0 },
      style: { pack: 'flat', grain: 0.03, lineBoil: 0, stepped: 1, captions: true, autoCut: false, visemeSet },
      characters: [
        buildCharacterFromPreset('haripada', 'haripada-babu', 220, 960, 1),
        buildCharacterFromPreset('rafi', 'rafi', 500, 960, -1),
      ],
      actions: [
        { id: 'a1', characterId: 'haripada', action: 'nod', start: 0.4, duration: 2.2 },
        { id: 'a2', characterId: 'rafi', action: 'surprisePop', start: dialogue[1].start - 0.1, duration: 1.5 },
        { id: 'a3', characterId: 'haripada', action: 'shrug', start: dialogue[2].start, duration: 2.1 },
      ],
      dialogue,
      markers: [
        { id: 'm1', name: 'wide', t: 0, camera: { x: 360, y: 640, zoom: 1 } },
        { id: 'm2', name: 'kerani-desk', t: dialogue[0].start, camera: { x: 250, y: 760, zoom: 1.38 } },
        { id: 'm3', name: 'yamdoot-shock', t: dialogue[1].start, camera: { x: 470, y: 760, zoom: 1.42 } },
        { id: 'm4', name: 'punchline', t: dialogue[2].start, camera: { x: 360, y: 690, zoom: 1.15 } },
      ],
    };
  }

  if (templateId === 'explainer') {
    const { dialogue, endTime } = buildDialogueSequence(
      [
        { id: 'd1', characterId: 'ayesha', text: 'Every frame in Animatic is a pure function of scene and time.', lang: 'en', emotion: 'happy', gap: 0.35 },
        { id: 'd2', characterId: 'nusrat', text: 'Same seed, same code, byte-identical frame hash!', lang: 'en', emotion: 'excited', gap: 0.4 },
      ],
      visemeSet,
      0.4
    );
    return {
      version: '3.0.0',
      templateId: 'explainer',
      name: 'explainer-determinism',
      title: 'Deterministic 2D Engine',
      subtitle: 'renderFrame(scene, t) → pure FrameState',
      aspect: '16:9',
      width: 1280,
      height: 720,
      fps: 30,
      duration: Math.max(8, endTime + 0.7),
      seed: 42,
      backgroundTop: '#10212b',
      backgroundBottom: '#1a3842',
      backdropKind: 'studio-grid',
      camera: { x: 640, y: 360, zoom: 1, rot: 0 },
      style: { pack: 'flat', grain: 0, lineBoil: 0, stepped: 1, captions: true, autoCut: false, visemeSet },
      characters: [
        buildCharacterFromPreset('ayesha', 'ayesha', 430, 590, 1),
        buildCharacterFromPreset('nusrat', 'nusrat', 840, 590, -1),
      ],
      actions: [
        { id: 'a1', characterId: 'ayesha', action: 'point', start: 0.5, duration: 2.5 },
        { id: 'a2', characterId: 'nusrat', action: 'clap', start: dialogue[1].start, duration: 2.2 },
      ],
      dialogue,
      markers: [
        { id: 'm1', name: 'intro', t: 0, camera: { x: 640, y: 360, zoom: 1 } },
        { id: 'm2', name: 'ayesha-cu', t: dialogue[0].start, camera: { x: 460, y: 400, zoom: 1.32 } },
        { id: 'm3', name: 'nusrat-cu', t: dialogue[1].start, camera: { x: 800, y: 410, zoom: 1.35 } },
      ],
    };
  }

  if (templateId === 'comedy-skit') {
    const { dialogue, endTime } = buildDialogueSequence(
      [
        { id: 'd1', characterId: 'haripada', text: 'এক কাপ চিনি ছাড়া চা দাও ভাই!', lang: 'bn', emotion: 'happy', gap: 0.35 },
        { id: 'd2', characterId: 'rafi', text: 'চা তো শেষ, গরম পানি চলবে?', lang: 'bn', emotion: 'curious', gap: 0.35 },
        { id: 'd3', characterId: 'nusrat', text: 'আমি কিন্তু নাচতে নাচতে চলে গেলাম!', lang: 'bn', emotion: 'excited', gap: 0.4 },
      ],
      visemeSet,
      0.4
    );
    return {
      version: '3.0.0',
      templateId: 'comedy-skit',
      name: 'tea-stall-dusk',
      title: 'সন্ধ্যার চায়ের আড্ডা',
      subtitle: 'Golden Hour Riverbank · Multi-speaker timing',
      aspect: '16:9',
      width: 1280,
      height: 720,
      fps: 30,
      duration: Math.max(8, endTime + 0.7),
      seed: 77,
      backgroundTop: '#312c51',
      backgroundBottom: '#e59866',
      backdropKind: 'tea-stall-dusk',
      camera: { x: 640, y: 360, zoom: 1, rot: 0 },
      style: { pack: 'papercut', grain: 0.04, lineBoil: 0.5, stepped: 2, captions: true, autoCut: true, visemeSet },
      characters: [
        buildCharacterFromPreset('haripada', 'haripada-babu', 390, 590, 1),
        buildCharacterFromPreset('rafi', 'rafi', 650, 590, -1),
        buildCharacterFromPreset('nusrat', 'nusrat', 900, 590, -1),
      ],
      actions: [
        { id: 'a1', characterId: 'haripada', action: 'wave', start: 0.3, duration: 1.8 },
        { id: 'a2', characterId: 'rafi', action: 'shrug', start: dialogue[1].start, duration: 1.7 },
        { id: 'a3', characterId: 'nusrat', action: 'dance', start: dialogue[2].start, duration: 2.5 },
      ],
      dialogue,
      markers: [
        { id: 'm1', name: 'wide', t: 0, camera: { x: 640, y: 360, zoom: 1 } },
        { id: 'm2', name: 'order', t: dialogue[0].start, camera: { x: 460, y: 400, zoom: 1.25 } },
        { id: 'm3', name: 'twist', t: dialogue[1].start, camera: { x: 640, y: 405, zoom: 1.32 } },
        { id: 'm4', name: 'dance-out', t: dialogue[2].start, camera: { x: 840, y: 410, zoom: 1.22 } },
      ],
    };
  }

  // Default: authentic bangladesh-starter ("A Morning in Dhaka") from packages/templates/src/bangladesh.ts
  const { dialogue, endTime } = buildDialogueSequence(
    [
      { id: 'd1', characterId: 'haripada', text: 'সুপ্রভাত, ঢাকা!', lang: 'bn', emotion: 'happy', gap: 0.38 },
      { id: 'd2', characterId: 'ayesha', text: 'চলো, শিখি!', lang: 'bn', emotion: 'proud', gap: 0.35 },
      { id: 'd3', characterId: 'rafi', text: 'চলো, সবাই!', lang: 'bn', emotion: 'excited', gap: 0.45 },
    ],
    visemeSet,
    0.55
  );

  return {
    version: '3.0.0',
    templateId: 'bangladesh-starter',
    name: 'bangladesh-starter',
    title: 'শুভ সকাল, ঢাকা!',
    subtitle: 'একটি ছোট্ট গল্প, আমাদের বাংলাদেশ থেকে',
    aspect: '16:9',
    width: 1280,
    height: 720,
    fps: 30,
    duration: Math.max(6.5, endTime + 0.9),
    seed: 17,
    backgroundTop: '#93d4e2',
    backgroundBottom: '#f4d59a',
    backdropKind: 'dhaka-riverfront',
    camera: { x: 640, y: 360, zoom: 1, rot: 0 },
    style: {
      pack: 'flat',
      grain: 0,
      lineBoil: 0,
      stepped: 1,
      captions: true,
      autoCut: false,
      visemeSet,
    },
    characters: [
      buildCharacterFromPreset('haripada', 'haripada-babu', 415, 590, 1),
      buildCharacterFromPreset('ayesha', 'ayesha', 698, 590, 1),
      buildCharacterFromPreset('rafi', 'rafi', 975, 590, -1),
    ],
    actions: [
      { id: 'a1', characterId: 'haripada', action: 'nod', start: 0.45, duration: 2.0 },
      { id: 'a2', characterId: 'ayesha', action: 'wave', start: 1.0, duration: 2.2 },
      { id: 'a3', characterId: 'rafi', action: 'hop', start: dialogue[2].start, duration: 1.8 },
    ],
    dialogue,
    markers: [
      { id: 'm1', name: 'wide', t: 0, camera: { x: 640, y: 360, zoom: 1 } },
      { id: 'm2', name: 'haripada-in', t: dialogue[0].start, camera: { x: 460, y: 405, zoom: 1.24 } },
      { id: 'm3', name: 'ayesha-wave', t: dialogue[1].start, camera: { x: 690, y: 400, zoom: 1.26 } },
      { id: 'm4', name: 'rafi-hop', t: dialogue[2].start, camera: { x: 880, y: 410, zoom: 1.24 } },
    ],
  };
}
