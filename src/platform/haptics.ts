export type ImpactStyle = 'light' | 'medium' | 'heavy';

export interface PlatformHaptics {
  impact(style: ImpactStyle): void;
}
