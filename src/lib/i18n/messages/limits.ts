import type { RuTranslation, Translation } from './translation';

/** Limitations: joints the user is sparing for a while. */
export const en = {
  'limits.joint.shoulder': 'Shoulder',
  'limits.joint.elbow': 'Elbow',
  'limits.joint.wrist': 'Wrist',
  'limits.joint.knee': 'Knee',
  'limits.joint.lowerBack': 'Lower back',
  'limits.joint.hip': 'Hip',
  'limits.joint.neck': 'Neck',
} as const;

export const de: Translation<typeof en> = {
  'limits.joint.shoulder': 'Schulter',
  'limits.joint.elbow': 'Ellenbogen',
  'limits.joint.wrist': 'Handgelenk',
  'limits.joint.knee': 'Knie',
  'limits.joint.lowerBack': 'Unterer Rücken',
  'limits.joint.hip': 'Hüfte',
  'limits.joint.neck': 'Nacken',
};

export const ru: RuTranslation<typeof en> = {
  'limits.joint.shoulder': 'Плечо',
  'limits.joint.elbow': 'Локоть',
  'limits.joint.wrist': 'Запястье',
  'limits.joint.knee': 'Колено',
  'limits.joint.lowerBack': 'Поясница',
  'limits.joint.hip': 'Тазобедренный сустав',
  'limits.joint.neck': 'Шея',
};
