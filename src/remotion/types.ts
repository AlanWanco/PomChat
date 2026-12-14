export interface ExportRange {
  start: number;
  end: number;
}

export interface BackgroundSlideItem {
  id: string;
  type?: 'image' | 'text' | 'audio-viz';
  name?: string;
  visible?: boolean;
  isTemplate?: boolean;
  image?: string;
  text?: string;
  intrinsicWidth?: number;
  intrinsicHeight?: number;
  start: number;
  end: number;
  fit?: 'cover' | 'contain' | 'fill';
  position?: 'center' | 'top' | 'bottom' | 'left' | 'right' | 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
  scale?: number;
  offsetX?: number;
  offsetY?: number;
  rotation?: number;
  backgroundOrder?: number;
  overlayOrder?: number;
  layer?: 'background' | 'overlay';
  inheritBackgroundFilters?: boolean;
  animationStyle?: 'none' | 'fade' | 'rise' | 'pop' | 'slide' | 'blur';
  animationDuration?: number;
  opacity?: number;
  imageBorderColor?: string;
  imageBorderWidth?: number;
  imageShadowColor?: string;
  imageShadowSize?: number;
  textColor?: string;
  textStrokeColor?: string;
  textStrokeWidth?: number;
  textShadowColor?: string;
  textShadowSize?: number;
  fontFamily?: string;
  fontSize?: number;
  fontWeight?: string;
  textAlign?: 'left' | 'center' | 'right';
  /** Audio visualization driven by the project audio. Time ranges, layer, order, transform,
   * opacity, visibility and animation behave exactly like image and text assets. */
  audioVizMode?: 'energy' | 'spectrum';
  audioVizColorMode?: 'solid' | 'gradient';
  audioVizColor?: string;
  audioVizColors?: string[];
  audioVizCornerStyle?: 'rounded' | 'square';
  audioVizAlignment?: 'center' | 'bottom';
  audioVizBars?: number;
  audioVizGain?: number;
  audioVizSmoothing?: number;
  audioVizWidth?: number;
  audioVizHeight?: number;
}

export interface SubtitleContentItem {
  start: number;
  end: number;
  speaker: string;
  type: 'text';
  text: string;
  visible?: boolean;
  /** Clear previously displayed bubbles when this subtitle appears. */
  clearBubblesBefore?: boolean;
}

export interface SpeakerStyle {
  bgColor?: string;
  textColor?: string;
  nameColor?: string;
  nameStrokeWidth?: number;
  nameStrokeColor?: string;
  borderRadius?: number;
  opacity?: number;
  borderWidth?: number;
  avatarBorderColor?: string;
  avatarBorderWidth?: number;
  borderColor?: string;
  borderOpacity?: number;
  margin?: number;
  paddingX?: number;
  paddingY?: number;
  annotationBorderRadius?: number;
  shadowSize?: number;
  fontFamily?: string;
  fontSize?: number;
  fontWeight?: string;
  nameFontFamily?: string;
  nameFontWeight?: string;
  scale?: number;
  maxWidth?: number;
  trackIndex?: number;
  trackPaddingLeft?: number;
  trackPaddingRight?: number;
  annotationPosition?: 'top' | 'bottom';
  annotationAlign?: 'left' | 'center' | 'right';
  annotationTextAlign?: 'left' | 'center' | 'right';
  annotationMarginX?: number;
  annotationFollowGlobalPadding?: boolean;
  bubbleShadow?: boolean;
  textShadow?: boolean;
  animationStyle?: 'none' | 'fade' | 'rise' | 'pop' | 'slide' | 'blur';
}

export interface SpeakerConfig {
  name?: string;
  avatar?: string;
  /** Whether this speaker reserves/renders an avatar in chat bubbles. */
  showAvatar?: boolean;
  side?: 'left' | 'right' | 'center';
  type?: 'speaker' | 'annotation';
  theme?: 'dark' | 'light';
  preset?: string;
  lockPreset?: boolean;
  style?: SpeakerStyle;
}

export interface FontPreset {
  id: string;
  name: string;
  family: string;
  filePath: string;
  weight?: string;
  style?: 'normal' | 'italic';
}

export interface PodchatExportInput {
  projectTitle?: string;
  transparentBackground?: boolean;
  fps: number;
  dimensions: {
    width: number;
    height: number;
  };
  audioPath?: string;
  /** Media URL of the precomputed analysis grid; set by the export worker. */
  audioVizGrid?: string;
  background?: {
    image?: string;
    blur?: number;
    brightness?: number;
    fit?: 'cover' | 'contain' | 'fill';
    position?: 'center' | 'top' | 'bottom' | 'left' | 'right' | 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
    duration?: number;
    renderStartsAtZero?: boolean;
    slides?: BackgroundSlideItem[];
  };
  chatLayout?: {
    paddingTop?: number;
    topFadeEnabled?: boolean;
    topFadeHeight?: number;
    paddingBottom?: number;
    paddingX?: number;
    paddingLeft?: number;
    paddingRight?: number;
    bubbleScale?: number;
    bubbleMaxWidthPercent?: number;
    bubbleLineHeight?: number;
    avatarSize?: number;
    speakerNameSize?: number;
    animationStyle?: 'none' | 'fade' | 'rise' | 'pop' | 'slide' | 'blur';
    animationDuration?: number;
    maxVisibleBubbles?: number;
    showAvatar?: boolean;
    showSpeakerName?: boolean;
    showTimestamp?: boolean;
    interruptionEnabled?: boolean;
    showMeta?: boolean;
    compactMode?: boolean;
    compactSpacing?: number;
    independentTracksEnabled?: boolean;
    trackCount?: number;
  };
  speakers: Record<string, SpeakerConfig>;
  content: SubtitleContentItem[];
  exportRange: ExportRange;
  fontPresets?: Record<string, FontPreset>;
}
