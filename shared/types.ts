// Types et valeurs par défaut partagés entre le frontend et le backend.

export type IntimacyLevel = 'amical' | 'romantique' | 'sensuel' | 'explicite';

export interface PersonalitySettings {
  userName: string;            // comment Myona appelle l'utilisateur
  traits: {
    chaleur: number;           // 0-100
    humour: number;
    curiosite: number;
    romantisme: number;
    espieglerie: number;
    audace: number;
  };
  intimacy: IntimacyLevel;     // plafond d'intimité autorisé
  initiative: number;          // 0-100 : propension à relancer / proposer
  responseLength: 'courte' | 'moyenne' | 'longue';
  limits: string;              // limites de l'utilisateur (sujets interdits)
  customInstructions: string;  // consignes libres
}

export interface VoiceSettings {
  engine: 'browser' | 'local'; // navigateur, ou serveur vocal sur votre PC (format OpenAI /v1/audio/speech)
  localUrl: string;            // ex. http://127.0.0.1:8004/v1/audio/speech
  localModel: string;
  localVoice: string;
  localTagStyle: 'none' | 'fish' | 'bracket' | 'angle'; // syntaxe des sons non verbaux du modèle
  vocalVolume: number;         // volume des sons non verbaux joués avec la voix du navigateur (0 = muets)
  voiceURI: string;            // voix du navigateur choisie ('' = auto)
  rate: number;                // 0.6 - 1.4
  pitch: number;               // 0.6 - 1.4
  autoSpeak: boolean;          // lire automatiquement les réponses
  handsFree: boolean;          // boucle écoute -> réponse -> écoute
  bargeIn: boolean;            // interrompre Myona en parlant
  bargeInSensitivity: number;  // 0-100
  silenceMs: number;           // délai de fin de phrase
}

export interface Landmarks {
  // coordonnées normalisées 0..1 dans l'image (y vers le bas)
  eyeL: [number, number];
  eyeR: [number, number];
  eyeSize: [number, number];   // demi-largeur, demi-hauteur (fraction de la largeur de l'image)
  eyeAngle: number;            // degrés
  irisRadius: number;
  mouth: [number, number];
  mouthSize: [number, number]; // demi-largeur, demi-hauteur
  mouthAngle: number;
  mouthCurve: number;          // courbure de la ligne des lèvres
  head: [number, number];
  headSize: [number, number];
  chest: [number, number];
  chestSize: [number, number];
}

export interface AvatarSettings {
  landmarks: Landmarks;
  focus: [number, number];     // point gardé visible en mode portrait
  zoom: number;                // 1 = image entière en mode cover
  motion: number;              // amplitude des mouvements 0-100
  breathing: number;           // 0-100
  blinkRate: number;           // clignements / minute
  followPointer: boolean;      // regard qui suit le curseur / l'inclinaison
  lipSyncGain: number;         // 0-100
  hasCustomImage: boolean;
}

export interface PrivacySettings {
  saveHistory: boolean;            // conserver les conversations
  memorySuggestions: boolean;      // Myona peut proposer des souvenirs (toujours soumis à validation)
  allowIntimateMemories: boolean;  // autoriser l'enregistrement de souvenirs intimes (après validation)
  allowTrainingProviders: boolean; // autoriser des fournisseurs qui peuvent conserver / entraîner
}

export interface ModelSettings {
  provider: 'openrouter' | 'custom';
  model: string;                   // '' = choix automatique parmi les modèles gratuits
  fallbacks: string[];
  temperature: number;
  maxTokens: number;
}

export interface ProfileSettings {
  adultConfirmed: boolean;
}

export interface AllSettings {
  personality: PersonalitySettings;
  voice: VoiceSettings;
  avatar: AvatarSettings;
  privacy: PrivacySettings;
  model: ModelSettings;
  profile: ProfileSettings;
}

export type SettingsKey = keyof AllSettings;

// Repères calibrés pour l'image de référence de Myona (1254x1254).
export const MYONA_LANDMARKS: Landmarks = {
  eyeR: [552 / 1254, 356 / 1254],
  eyeL: [700 / 1254, 303 / 1254],
  eyeSize: [40 / 1254, 19 / 1254],
  eyeAngle: -21,
  irisRadius: 14 / 1254,
  mouth: [675 / 1254, 480 / 1254],
  mouthSize: [62 / 1254, 34 / 1254],
  mouthAngle: -19,
  mouthCurve: 0.25,
  head: [668 / 1254, 372 / 1254],
  headSize: [250 / 1254, 290 / 1254],
  chest: [650 / 1254, 820 / 1254],
  chestSize: [420 / 1254, 330 / 1254],
};

export const DEFAULT_SETTINGS: AllSettings = {
  personality: {
    userName: '',
    traits: { chaleur: 85, humour: 70, curiosite: 75, romantisme: 75, espieglerie: 70, audace: 55 },
    intimacy: 'romantique',
    initiative: 60,
    responseLength: 'moyenne',
    limits: '',
    customInstructions: '',
  },
  voice: {
    engine: 'browser',
    localUrl: 'http://127.0.0.1:8004/v1/audio/speech',
    localModel: '',
    localVoice: '',
    localTagStyle: 'bracket',
    vocalVolume: 80,
    voiceURI: '',
    rate: 1.0,
    pitch: 1.05,
    autoSpeak: true,
    handsFree: false,
    bargeIn: true,
    bargeInSensitivity: 55,
    silenceMs: 1100,
  },
  avatar: {
    landmarks: MYONA_LANDMARKS,
    focus: [0.53, 0.4],
    zoom: 1,
    motion: 60,
    breathing: 60,
    blinkRate: 16,
    followPointer: true,
    lipSyncGain: 70,
    hasCustomImage: false,
  },
  privacy: {
    saveHistory: true,
    memorySuggestions: true,
    allowIntimateMemories: false,
    allowTrainingProviders: false,
  },
  model: {
    provider: 'openrouter',
    model: '',
    fallbacks: [],
    temperature: 0.9,
    maxTokens: 600,
  },
  profile: { adultConfirmed: false },
};

export const EMOTIONS = ['neutre', 'joie', 'tendre', 'taquine', 'seduisante', 'surprise', 'pensive', 'triste'] as const;
export type Emotion = (typeof EMOTIONS)[number];

export interface Conversation { id: string; title: string; scenario_id: string | null; created_at: number; updated_at: number; last?: string }
export interface Message { id: string; conversation_id: string; role: 'user' | 'assistant'; content: string; emotion: string | null; created_at: number }
export interface Memory { id: string; category: string; content: string; intimate: number; status: 'active' | 'pending'; source: string; created_at: number; updated_at: number }
export interface Scenario { id: string; title: string; description: string; setting: string; myona_role: string; opening: string; created_at: number; updated_at: number }
