import React from 'react';
import { AbsoluteFill, Audio, Img, Loop, OffthreadVideo, Sequence, continueRender, delayRender, useCurrentFrame, useVideoConfig } from 'remotion';
import { Gif } from '@remotion/gif';
import type { BackgroundSlideItem, PodchatExportInput } from './types';
import { ChatAnnotationBubble, ChatMessageBubble, computeInterruptedMessageRows, computeSimpleMessageRows, getBubbleAnimationWindow, getBubbleMotionState, getItemsAfterLastClear } from '../components/chat/SharedChatBubbles';
import { getTextAssetLayout, getTextAssetSvgMetrics } from './textAssetLayout';
import { AudioVizAsset } from './AudioVizAsset';
import { decodeAudioVizGrid, type AudioVizGrid } from './audioVizGrid';
import { buildFontFaceCss, withCjkFontFallback } from '../fontPresets';
import { AVATAR_PLACEHOLDER } from '../utils/avatarFallback';

const CompositionAvatarImg: React.FC<{
  src: string;
  alt: string;
  style: React.CSSProperties;
}> = ({ src, alt, style }) => {
  const [failedSrc, setFailedSrc] = React.useState<string | null>(null);
  const [loadedSrc, setLoadedSrc] = React.useState<string | null>(null);
  const effectiveSrc = !src || failedSrc === src ? AVATAR_PLACEHOLDER : src;
  const isHttp = /^https?:\/\//i.test(effectiveSrc);

  React.useEffect(() => {
    // Remotion reserves 2s of the 10s deadline. Include the local media server too.
    if (!isHttp || loadedSrc === effectiveSrc) return;
    const timer = window.setTimeout(() => {
      setFailedSrc(src);
    }, 5000);
    return () => window.clearTimeout(timer);
  }, [effectiveSrc, isHttp, loadedSrc, src]);

  return (
    <Img
      key={effectiveSrc}
      src={effectiveSrc}
      alt={alt}
      style={style}
      maxRetries={0}
      delayRenderTimeoutInMilliseconds={10000}
      onLoad={() => setLoadedSrc(effectiveSrc)}
      onError={() => {
        if (effectiveSrc !== AVATAR_PLACEHOLDER) {
          setFailedSrc(src);
        }
      }}
    />
  );
};

const MESSAGE_FALLBACK_COUNT = 32;
const renderCompositionBubble = ({ outerStyle, contentStyle, children }: { outerStyle: React.CSSProperties; contentStyle: React.CSSProperties; children: React.ReactNode }) => (
  <div style={outerStyle}>
    <div style={contentStyle}>{children}</div>
  </div>
);


/**
 * Fetch the precomputed analysis. Rendering waits for it, and a missing or broken
 * file degrades to the silent baseline instead of failing the export.
 */
const useAudioVizGrid = (url?: string) => {
  const [grid, setGrid] = React.useState<AudioVizGrid | null>(null);
  React.useEffect(() => {
    if (!url) {
      setGrid(null);
      return;
    }
    let cancelled = false;
    const handle = delayRender('Loading audio visualization data');
    let settled = false;
    const release = () => {
      if (settled) return;
      settled = true;
      continueRender(handle);
    };
    void (async () => {
      try {
        const response = await fetch(url);
        if (!response.ok) throw new Error(`Request failed with status ${response.status}`);
        const decoded = decodeAudioVizGrid(await response.arrayBuffer());
        if (!decoded) throw new Error('The analysis file is not readable');
        if (!cancelled) setGrid(decoded);
      } catch (error) {
        console.warn('Audio visualization data is unavailable:', error);
      } finally {
        release();
      }
    })();
    return () => {
      cancelled = true;
      release();
    };
  }, [url]);
  return grid;
};

const parseSizePx = (value: string | number | undefined, fallback: number) => {
  if (typeof value === 'number') return value;
  if (typeof value === 'string') {
    const parsed = Number.parseFloat(value);
    if (Number.isFinite(parsed)) return Math.max(1, parsed);
  }
  return Math.max(1, fallback);
};

const fitSizeWithin = ({
  sourceWidth,
  sourceHeight,
  maxWidth,
  maxHeight,
}: {
  sourceWidth: number;
  sourceHeight: number;
  maxWidth: number;
  maxHeight: number;
}) => {
  const safeSourceWidth = Math.max(1, sourceWidth);
  const safeSourceHeight = Math.max(1, sourceHeight);
  const widthRatio = maxWidth / safeSourceWidth;
  const heightRatio = maxHeight / safeSourceHeight;
  const ratio = Math.min(widthRatio, heightRatio, 1);

  return {
    width: Math.max(1, Math.round(safeSourceWidth * ratio)),
    height: Math.max(1, Math.round(safeSourceHeight * ratio)),
  };
};

const MarkdownGif = ({
  gifKey,
  src,
  style,
  startFrame = 0,
}: {
  gifKey: string;
  src: string;
  style: React.CSSProperties;
  startFrame?: number;
}) => {
  const maxWidth = parseSizePx(style.maxWidth as string | number | undefined, 320);
  const maxHeight = parseSizePx(style.maxHeight as string | number | undefined, 240);
  const [displaySize, setDisplaySize] = React.useState<{ width: number; height: number } | null>(null);

  const gif = (
    <Gif
      key={gifKey}
      src={src}
      fit="fill"
      width={displaySize?.width ?? maxWidth}
      height={displaySize?.height ?? maxHeight}
      delayRenderTimeoutInMilliseconds={120000}
      onLoad={({ width, height }) => {
        const next = fitSizeWithin({ sourceWidth: width, sourceHeight: height, maxWidth, maxHeight });
        setDisplaySize((prev) => (prev?.width === next.width && prev?.height === next.height ? prev : next));
      }}
      style={{
        ...style,
        display: 'block',
        width: `${displaySize?.width ?? maxWidth}px`,
        height: `${displaySize?.height ?? maxHeight}px`,
        maxWidth: `${maxWidth}px`,
        maxHeight: `${maxHeight}px`,
      }}
    />
  );

  return startFrame > 0 ? <Sequence from={-startFrame}>{gif}</Sequence> : gif;
};

const renderSlideText = ({
  slide,
  currentTime,
  blur = 0,
  brightness = 1,
}: {
  slide: BackgroundSlideItem;
  currentTime: number;
  blur?: number;
  brightness?: number;
}) => {
  const animationStyle = slide.animationStyle || 'fade';
  const animationDuration = slide.animationDuration ?? 0.24;
  const instantAppearanceEpsilon = animationStyle === 'none' || animationDuration <= 0 ? (1 / 120) : 0;
  const appearanceTime = Math.max(0, slide.start - (animationStyle === 'none' ? 0 : animationDuration) - instantAppearanceEpsilon);
  const progress = animationStyle === 'none' || animationDuration <= 0 ? 1 : Math.max(0, Math.min(1, (currentTime - appearanceTime) / animationDuration));
  const disappearProgress = typeof slide.end === 'number' && currentTime > slide.end && animationStyle !== 'none' && animationDuration > 0
    ? Math.max(0, Math.min(1, 1 - ((currentTime - slide.end) / animationDuration)))
    : 1;
  const motionState = getBubbleMotionState(progress * disappearProgress, animationStyle, 'left');
  const { textLines, fontSize, strokeWidth, estimatedWidth, estimatedHeight } = getTextAssetLayout(slide);
  const shadowSize = slide.textShadowSize ?? 0;
  const textAlign = slide.textAlign || 'center';
  const alignTransformX = textAlign === 'left' ? '0%' : textAlign === 'right' ? '-100%' : '-50%';
  const { textAnchorX, getLineY } = getTextAssetSvgMetrics({ width: estimatedWidth, height: estimatedHeight, fontSize, lineCount: textLines.length, textAlign });

  return (
    <AbsoluteFill style={{ pointerEvents: 'none' }}>
      <div
        style={{
          position: 'absolute',
          left: '50%',
          top: '50%',
          transform: `translate(${alignTransformX}, -50%) translate(${slide.offsetX ?? 0}px, ${slide.offsetY ?? 0}px) rotate(${slide.rotation ?? 0}deg) scale(${slide.scale ?? 1}) ${motionState.transform || ''}`.trim(),
          transformOrigin: '50% 50%',
          opacity: (slide.opacity ?? 1) * motionState.opacity,
          filter: `blur(${blur}px) brightness(${brightness})`,
          fontFamily: withCjkFontFallback(slide.fontFamily || 'system-ui'),
          fontSize: `${fontSize}px`,
          fontWeight: slide.fontWeight || '700',
          lineHeight: 1.15,
          color: slide.textColor || '#FFFFFF',
          whiteSpace: 'pre-wrap',
          textAlign: textAlign as React.CSSProperties['textAlign'],
          width: `${estimatedWidth}px`,
          height: `${estimatedHeight}px`,
        }}
      >
        <svg width={estimatedWidth} height={estimatedHeight} overflow="visible" style={{ display: 'block' }}>
          <g>
          {textLines.map((line, index) => (
            <text
              key={`${line}-${index}`}
              x={textAnchorX}
              y={getLineY(index)}
              textAnchor={textAlign === 'left' ? 'start' : textAlign === 'right' ? 'end' : 'middle'}
              dominantBaseline="hanging"
              fontFamily={withCjkFontFallback(slide.fontFamily || 'system-ui')}
              fontSize={fontSize}
              fontWeight={slide.fontWeight || '700'}
              fill={slide.textColor || '#FFFFFF'}
              stroke={strokeWidth > 0 ? (slide.textStrokeColor || '#000000') : 'none'}
              strokeWidth={strokeWidth}
              paintOrder="stroke"
              filter={shadowSize > 0 ? `drop-shadow(0 0 ${shadowSize}px ${slide.textShadowColor || '#00000088'})` : undefined}
            >
              {line || ' '}
            </text>
          ))}
          </g>
        </svg>
      </div>
    </AbsoluteFill>
  );
};

const renderSlideAsset = ({
  src,
  blur,
  brightness,
  scale = 1,
  offsetX = 0,
  offsetY = 0,
  rotation = 0,
  opacity = 1,
  imageBorderColor = '#FFFFFF',
  imageBorderWidth = 0,
  imageShadowColor = '#00000066',
  imageShadowSize = 0,
  intrinsicWidth,
  intrinsicHeight,
  animationStyle = 'none',
  animationDuration = 0.2,
  currentTime,
  start = 0,
  end,
  fps,
  exportStart = 0,
  width,
  height,
}: {
  src?: string;
  blur: number;
  brightness: number;
  scale?: number;
  offsetX?: number;
  offsetY?: number;
  rotation?: number;
  opacity?: number;
  imageBorderColor?: string;
  imageBorderWidth?: number;
  imageShadowColor?: string;
  imageShadowSize?: number;
  intrinsicWidth?: number;
  intrinsicHeight?: number;
  animationStyle?: 'none' | 'fade' | 'rise' | 'pop' | 'slide' | 'blur';
  animationDuration?: number;
  currentTime: number;
  start?: number;
  end?: number;
  fps: number;
  exportStart?: number;
  width: number;
  height: number;
}) => {
  if (!src) return null;
  const hasAnimation = (animationStyle || 'fade') !== 'none' && animationDuration > 0;
  const appearanceTime = Math.max(0, start - (hasAnimation ? animationDuration : 0));
  const progress = animationStyle === 'none' || animationDuration <= 0 ? 1 : Math.max(0, Math.min(1, (currentTime - appearanceTime) / animationDuration));
  const disappearProgress = typeof end === 'number' && currentTime > end && hasAnimation
    ? Math.max(0, Math.min(1, 1 - ((currentTime - end) / animationDuration)))
    : 1;
  const motionState = getBubbleMotionState(progress * disappearProgress, animationStyle, 'left');
  const mediaStartFrame = Math.round((appearanceTime - exportStart) * fps);
  const sequenceFrom = Math.max(0, mediaStartFrame);
  const trimBefore = Math.max(0, -mediaStartFrame);
  const baseWidth = intrinsicWidth ?? width;
  const baseHeight = intrinsicHeight ?? height;
  const style: React.CSSProperties = {
    width: '100%',
    height: '100%',
    objectFit: 'fill',
    filter: `blur(${blur}px) brightness(${brightness})`,
    transform: `translate(${offsetX}px, ${offsetY}px) rotate(${rotation}deg) scale(${scale}) ${motionState.transform || ''}`.trim(),
    transformOrigin: '50% 50%',
    opacity: opacity * motionState.opacity,
    boxShadow: [
      imageBorderWidth > 0 ? `inset 0 0 0 ${imageBorderWidth}px ${imageBorderColor}` : null,
      imageShadowSize > 0 ? `0 0 ${imageShadowSize}px ${imageShadowColor}` : null,
    ].filter(Boolean).join(', ') || undefined,
    display: 'block'
  };
  const wrapperStyle: React.CSSProperties = {
    position: 'absolute',
    left: '50%',
    top: '50%',
    width: baseWidth,
    height: baseHeight,
    transform: 'translate(-50%, -50%)',
    overflow: 'visible',
  };

  if (/\.gif(\?|$)/i.test(src)) {
    return (
      <div style={wrapperStyle}>
        <Sequence from={mediaStartFrame}>
          <Gif src={src} width={baseWidth} height={baseHeight} fit="fill" delayRenderTimeoutInMilliseconds={120000} style={style} />
        </Sequence>
      </div>
    );
  }
  if (/\.(mp4|webm|mov|mkv)(\?|$)/i.test(src)) {
    return (
      <div style={wrapperStyle}>
        <Sequence from={sequenceFrom}>
          <OffthreadVideo src={src} muted trimBefore={trimBefore} style={style} />
        </Sequence>
      </div>
    );
  }
  return <div style={wrapperStyle}><Img src={src} style={style} /></div>;
};

export const PodchatComposition: React.FC<PodchatExportInput> = (props) => {
  const frame = useCurrentFrame();
  const audioVizGrid = useAudioVizGrid(props.audioVizGrid);
  const { fps, width, height } = useVideoConfig();
  const currentTime = props.exportRange.start + frame / fps;
  const avatarStartFrame = Math.max(0, Math.round(props.exportRange.start * fps));
  const layoutScale = width / (props.dimensions.width || width);
  const effectiveScale = Math.max(0.35, layoutScale);
  const animationDuration = props.chatLayout?.animationDuration ?? 0.2;
  const leftPadding = (props.chatLayout?.paddingLeft ?? props.chatLayout?.paddingX ?? 48) * effectiveScale;
  const rightPadding = (props.chatLayout?.paddingRight ?? props.chatLayout?.paddingX ?? 48) * effectiveScale;
  const topPadding = (props.chatLayout?.paddingTop ?? 48) * effectiveScale;
  const bottomPadding = (props.chatLayout?.paddingBottom ?? 80) * effectiveScale;
  const chatContentWidth = Math.max(1, width - leftPadding - rightPadding);
  const topFadeHeight = Math.max(20, (props.chatLayout?.topFadeHeight ?? 120) * effectiveScale);
  const topFadeStyle = React.useMemo(() => (
    props.chatLayout?.topFadeEnabled
      ? {
          WebkitMaskImage: `linear-gradient(to bottom, transparent 0px, black ${topFadeHeight}px, black 100%)`,
          maskImage: `linear-gradient(to bottom, transparent 0px, black ${topFadeHeight}px, black 100%)`,
          WebkitMaskRepeat: 'no-repeat',
          maskRepeat: 'no-repeat',
          WebkitMaskSize: '100% 100%',
          maskSize: '100% 100%',
        } as React.CSSProperties
      : undefined
  ), [props.chatLayout?.topFadeEnabled, topFadeHeight]);
  const backgroundObjectFit = props.background?.fit === 'contain' || props.background?.fit === 'fill' ? props.background.fit : 'cover';
  const backgroundVideoDurationFrames = typeof props.background?.duration === 'number' && props.background.duration > 0
    ? Math.max(1, Math.round(props.background.duration * fps))
    : null;
  const backgroundMediaStartFrame = props.background?.renderStartsAtZero
    ? 0
    : backgroundVideoDurationFrames
    ? Math.floor((props.exportRange.start * fps) % backgroundVideoDurationFrames)
    : Math.max(0, Math.round(props.exportRange.start * fps));
  const backgroundVideoStartFrame = backgroundMediaStartFrame;
  const backgroundVideoSequenceFrom = !props.background?.renderStartsAtZero && backgroundVideoStartFrame > 0
    ? -backgroundVideoStartFrame
    : 0;
  const backgroundObjectPosition = (() => {
    switch (props.background?.position) {
      case 'top': return 'center top';
      case 'bottom': return 'center bottom';
      case 'left': return 'left center';
      case 'right': return 'right center';
      case 'top-left': return 'left top';
      case 'top-right': return 'right top';
      case 'bottom-left': return 'left bottom';
      case 'bottom-right': return 'right bottom';
      default: return 'center center';
    }
  })();

  const preparedContent = React.useMemo(() => {
    const defaultAnimationStyle = props.chatLayout?.animationStyle || 'rise';
    return [...props.content]
      .filter((item) => item.visible !== false)
      .sort((a, b) => a.start - b.start || a.end - b.end)
      .map((item, contentIndex) => {
        const speaker = props.speakers[item.speaker];
        if (!speaker) {
          return null;
        }
        const isAnnotation = speaker.type === 'annotation';
        const animationStyle = isAnnotation
          ? (speaker.style?.animationStyle || defaultAnimationStyle)
          : defaultAnimationStyle;
        const { appearanceTime, disappearanceTime } = getBubbleAnimationWindow({
          start: item.start,
          end: item.end,
          animationStyle,
          animationDuration,
        });
        return {
          ...item,
          contentIndex,
          speakerId: item.speaker,
          isAnnotation,
          animationStyle,
          appearanceTime,
          disappearanceTime,
          bubbleItem: {
            key: `${contentIndex}`,
            start: item.start,
            end: item.end,
            text: item.text,
            speakerId: item.speaker,
          },
        };
      })
      .filter((entry): entry is NonNullable<typeof entry> => entry !== null);
  }, [props.content, props.speakers, props.chatLayout?.animationStyle, animationDuration]);

  const speakerMetaMap = React.useMemo(
    () => Object.fromEntries(Object.entries(props.speakers).map(([key, value]) => [key, { side: value.side, type: value.type }])),
    [props.speakers]
  );

  const preparedSlides = React.useMemo(() => {
    const below: Array<{ slide: BackgroundSlideItem; appearanceTime: number; disappearanceTime: number }> = [];
    const above: Array<{ slide: BackgroundSlideItem; appearanceTime: number; disappearanceTime: number }> = [];
    for (const slide of props.background?.slides || []) {
      if (slide.visible === false) continue;
      const slideAnimationDuration = slide.animationDuration ?? 0.24;
      const hasAnimation = (slide.animationStyle || 'fade') !== 'none' && slideAnimationDuration > 0;
      const instantAppearanceEpsilon = hasAnimation ? 0 : (1 / Math.max(1, fps));
      const entry = {
        slide,
        appearanceTime: Math.max(0, slide.start - (hasAnimation ? slideAnimationDuration : 0) - instantAppearanceEpsilon),
        disappearanceTime: slide.end + (hasAnimation ? slideAnimationDuration : 0),
      };
      if (slide.layer === 'overlay') {
        above.push(entry);
      } else {
        below.push(entry);
      }
    }
    below.sort((a, b) => (a.slide.backgroundOrder ?? 0) - (b.slide.backgroundOrder ?? 0));
    above.sort((a, b) => (a.slide.overlayOrder ?? 0) - (b.slide.overlayOrder ?? 0));
    return { below, above };
  }, [props.background?.slides, fps]);

  const preparedIndexByContentIndex = React.useMemo(
    () => new Map(preparedContent.map((entry, index) => [entry.contentIndex, index])),
    [preparedContent]
  );
  const appearedBubbleItems = preparedContent.filter((item) => currentTime >= item.appearanceTime);
  const activeBubbleItems = getItemsAfterLastClear(appearedBubbleItems);
  const appearedMessageIndices: number[] = [];
  for (const item of activeBubbleItems) {
    if (!item.isAnnotation) {
      const idx = preparedIndexByContentIndex.get(item.contentIndex);
      if (idx !== undefined) {
        appearedMessageIndices.push(idx);
      }
    }
  }
  const appearedMessageKey = appearedMessageIndices.join(',');

  const { visibleMessageRows, flatVisibleMessages, trackLayout } = React.useMemo(() => {
    const messages = appearedMessageKey
      ? appearedMessageKey.split(',').map((indexStr) => preparedContent[Number(indexStr)]).filter(Boolean)
      : [];
    const maxVisible = props.chatLayout?.maxVisibleBubbles ?? MESSAGE_FALLBACK_COUNT;
    const rows = ((props.chatLayout?.interruptionEnabled ?? true) ? computeInterruptedMessageRows : computeSimpleMessageRows)(
      messages,
      speakerMetaMap,
      maxVisible,
    );
    const flat = rows.flatMap((row) => [row.left, row.right].filter(Boolean));

    const enabled = Boolean(props.chatLayout?.independentTracksEnabled);
    const trackCount = Math.max(1, Math.round(props.chatLayout?.trackCount ?? 1));
    if (!enabled || trackCount <= 1) {
      return { visibleMessageRows: rows, flatVisibleMessages: flat, trackLayout: null };
    }

    const tracks = Array.from({ length: trackCount }, (_, index) => ({ index, items: [] as typeof messages }));
    for (let index = 0; index < trackCount; index += 1) {
      const trackMessages = messages.filter((item) => {
        const speaker = props.speakers[item.speaker];
        const trackIndex = Math.max(0, Math.min(trackCount - 1, ((speaker?.style?.trackIndex ?? 1) - 1)));
        return trackIndex === index;
      });
      tracks[index].items = trackMessages.slice(-maxVisible);
    }

    return {
      visibleMessageRows: rows,
      flatVisibleMessages: flat,
      trackLayout: { trackCount, tracks },
    };
  }, [
    appearedMessageKey,
    preparedContent,
    props.chatLayout?.interruptionEnabled,
    props.chatLayout?.maxVisibleBubbles,
    props.chatLayout?.independentTracksEnabled,
    props.chatLayout?.trackCount,
    props.speakers,
    speakerMetaMap,
  ]);

  const visibleAnnotations = activeBubbleItems.filter((item) => item.isAnnotation && currentTime <= item.disappearanceTime);
  const topAnnotations = visibleAnnotations.filter((item) => props.speakers[item.speaker]?.style?.annotationPosition === 'top');
  const bottomAnnotations = visibleAnnotations.filter((item) => (props.speakers[item.speaker]?.style?.annotationPosition ?? 'bottom') === 'bottom');
  const backgroundSlidesBelowChat = preparedSlides.below
    .filter((entry) => currentTime >= entry.appearanceTime && currentTime <= entry.disappearanceTime)
    .map((entry) => entry.slide);
  const backgroundSlidesAboveChat = preparedSlides.above
    .filter((entry) => currentTime >= entry.appearanceTime && currentTime <= entry.disappearanceTime)
    .map((entry) => entry.slide);

  const baseBackgroundColor = props.transparentBackground ? 'rgba(0,0,0,0)' : '#1f2937';
  const fontFaceCss = React.useMemo(() => buildFontFaceCss(props.fontPresets), [props.fontPresets]);

  const renderCompositionInlineImage = React.useCallback(
    ({ src, alt, key, style }: { src: string; alt: string; key?: string; style: React.CSSProperties }) => (
      /\.gif(\?|$)/i.test(src)
        ? <MarkdownGif gifKey={key || src} src={src} style={style} startFrame={avatarStartFrame} />
        : <Img key={key || src} src={src} alt={alt} style={style} />
    ),
    [avatarStartFrame]
  );

  const compositionAvatarRenderers = React.useMemo(() => {
    const renderers: Record<string, (args: { src: string; alt: string; style: React.CSSProperties }) => React.ReactNode> = {};
    const bubbleScale = props.chatLayout?.bubbleScale ?? 1.5;
    const combinedScale = Math.max(0.1, layoutScale) * bubbleScale;
    const trimBeforeFrames = Math.max(0, Math.round(props.exportRange.start * props.fps));
    for (const [speakerId, speaker] of Object.entries(props.speakers)) {
      const borderWidth = speaker.style?.avatarBorderWidth != null
        ? Math.round(parseFloat(String(speaker.style.avatarBorderWidth)) * combinedScale)
        : Math.max(2, Math.round(4 * combinedScale));
      const borderColor = speaker.style?.avatarBorderColor || '#ffffff';
      renderers[speakerId] = ({ src, alt, style }) => {
        const outerWidth = parseSizePx(style.width, 80);
        const outerHeight = parseSizePx(style.height, 80);
        const innerWidth = Math.max(1, outerWidth - borderWidth * 2);
        const innerHeight = Math.max(1, outerHeight - borderWidth * 2);
        return (
          <div
            style={{
              width: style.width,
              height: style.height,
              minWidth: style.minWidth,
              position: 'relative',
              borderRadius: style.borderRadius,
              overflow: 'hidden',
              boxSizing: 'border-box',
              backgroundColor: borderColor,
              boxShadow: style.boxShadow,
              border: `${borderWidth}px solid ${borderColor}`
            }}
          >
            {/\.gif(\?|$)/i.test(src)
              ? <Sequence from={-avatarStartFrame}>
                  <Gif
                    src={src}
                    width={innerWidth}
                    height={innerHeight}
                    fit="cover"
                    delayRenderTimeoutInMilliseconds={120000}
                    style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', display: 'block' }}
                  />
                </Sequence>
              : /\.mp4(\?|$)|\.webm(\?|$)|\.mov(\?|$)|\.mkv(\?|$)/i.test(src)
                ? <OffthreadVideo src={src} muted trimBefore={trimBeforeFrames} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                : <CompositionAvatarImg src={src} alt={alt} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />}
          </div>
        );
      };
    }
    return renderers;
  }, [props.speakers, props.chatLayout?.bubbleScale, layoutScale, avatarStartFrame, props.exportRange.start, props.fps]);

  return (
    <AbsoluteFill style={{ backgroundColor: baseBackgroundColor, overflow: 'hidden', fontFamily: 'system-ui' }}>
      {fontFaceCss ? <style>{fontFaceCss}</style> : null}
      {props.background?.image ? (
        <AbsoluteFill>
          {/\.gif(\?|$)/i.test(props.background.image) ? (
            <Sequence from={-backgroundMediaStartFrame}>
              <Gif
                src={props.background.image}
                width={props.dimensions.width || width}
                height={props.dimensions.height || height}
                fit={backgroundObjectFit as 'fill' | 'contain' | 'cover'}
                delayRenderTimeoutInMilliseconds={120000}
                style={{
                  width: '100%',
                  height: '100%',
                  filter: `blur(${props.background.blur ?? 0}px) brightness(${props.background.brightness ?? 1})`,
                  transform: backgroundObjectFit === 'cover' ? 'scale(1.05)' : undefined,
                  transformOrigin: backgroundObjectPosition,
                  display: 'block'
                }}
              />
            </Sequence>
          ) : /\.(mp4|webm|mov|mkv)(\?|$)/i.test(props.background.image) ? (
            backgroundVideoDurationFrames ? (
              <Sequence from={backgroundVideoSequenceFrom}>
                <Loop durationInFrames={backgroundVideoDurationFrames}>
                  <OffthreadVideo
                    src={props.background.image}
                    muted
                    style={{
                      width: '100%',
                      height: '100%',
                      objectFit: backgroundObjectFit,
                      objectPosition: backgroundObjectPosition,
                      filter: `blur(${props.background.blur ?? 0}px) brightness(${props.background.brightness ?? 1})`,
                      transform: backgroundObjectFit === 'cover' ? 'scale(1.05)' : undefined,
                      transformOrigin: backgroundObjectPosition
                    }}
                  />
                </Loop>
              </Sequence>
            ) : (
              <Sequence from={backgroundVideoSequenceFrom}>
                <OffthreadVideo
                  src={props.background.image}
                  muted
                  style={{
                    width: '100%',
                    height: '100%',
                    objectFit: backgroundObjectFit,
                    objectPosition: backgroundObjectPosition,
                    filter: `blur(${props.background.blur ?? 0}px) brightness(${props.background.brightness ?? 1})`,
                    transform: backgroundObjectFit === 'cover' ? 'scale(1.05)' : undefined,
                    transformOrigin: backgroundObjectPosition
                  }}
                />
              </Sequence>
            )
          ) : (
            <Img
              src={props.background.image}
              style={{
                width: '100%',
                height: '100%',
                objectFit: backgroundObjectFit,
                objectPosition: backgroundObjectPosition,
                filter: `blur(${props.background.blur ?? 0}px) brightness(${props.background.brightness ?? 1})`,
                transform: backgroundObjectFit === 'cover' ? 'scale(1.05)' : undefined,
                transformOrigin: backgroundObjectPosition
              }}
            />
          )}
        </AbsoluteFill>
      ) : null}
      {backgroundSlidesBelowChat.map((slide) => (
        <AbsoluteFill key={`bg-slide-${slide.id}`}>
          {slide.type === 'audio-viz'
            ? <AudioVizAsset
                slide={slide}
                grid={audioVizGrid}
                currentTime={currentTime}
                canvasWidth={props.dimensions.width || width}
                canvasHeight={props.dimensions.height || height}
                blur={slide.inheritBackgroundFilters === false ? 0 : (props.background?.blur ?? 0)}
                brightness={slide.inheritBackgroundFilters === false ? 1 : (props.background?.brightness ?? 1)}
                label={slide.name || 'audio visualization'}
              />
            : slide.type === 'text'
            ? renderSlideText({ slide, currentTime, blur: slide.inheritBackgroundFilters === false ? 0 : (props.background?.blur ?? 0), brightness: slide.inheritBackgroundFilters === false ? 1 : (props.background?.brightness ?? 1) })
            : renderSlideAsset({
                src: slide.image,
                blur: slide.inheritBackgroundFilters === false ? 0 : (props.background?.blur ?? 0),
                brightness: slide.inheritBackgroundFilters === false ? 1 : (props.background?.brightness ?? 1),
                scale: slide.scale ?? 1,
                offsetX: slide.offsetX ?? 0,
                offsetY: slide.offsetY ?? 0,
                rotation: slide.rotation ?? 0,
                opacity: slide.opacity ?? 1,
                imageBorderColor: slide.imageBorderColor || '#FFFFFF',
                imageBorderWidth: slide.imageBorderWidth ?? 0,
                imageShadowColor: slide.imageShadowColor || '#00000066',
                imageShadowSize: slide.imageShadowSize ?? 0,
                intrinsicWidth: slide.intrinsicWidth,
                intrinsicHeight: slide.intrinsicHeight,
                animationStyle: slide.animationStyle || 'fade',
                animationDuration: slide.animationDuration ?? 0.24,
                currentTime,
                start: slide.start,
                end: slide.end,
                fps,
                exportStart: props.exportRange.start,
                width: props.dimensions.width || width,
                height: props.dimensions.height || height,
              })}
        </AbsoluteFill>
      ))}
      {props.audioPath ? (
        <Sequence from={0}>
          <Audio src={props.audioPath} startFrom={Math.max(0, Math.round(props.exportRange.start * fps))} />
        </Sequence>
      ) : null}

      <AbsoluteFill
          style={{
            paddingTop: topPadding,
            paddingLeft: leftPadding,
            paddingRight: rightPadding,
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between'
        }}
      >
          <div style={{ flex: 1, minHeight: 0, overflow: 'hidden', position: 'relative', ...topFadeStyle }}>
          <div style={{ position: 'absolute', left: 0, right: 0, bottom: bottomPadding, display: 'flex', flexDirection: 'column' }}>
            {trackLayout ? (
              <div style={{ display: 'flex', width: '100%', alignItems: 'flex-end' }}>
                {trackLayout.tracks.map((track) => {
                  const trackWidth = chatContentWidth / trackLayout.trackCount;
                  return (
                    <div key={`track-${track.index}`} style={{ width: `${100 / trackLayout.trackCount}%`, minWidth: 0, position: 'relative' }}>
                      <div style={{ display: 'flex', flexDirection: 'column', width: '100%' }}>
                        {track.items.map((item, itemIndex) => {
                          const speaker = props.speakers[item.speaker];
                          if (!speaker) return null;
                          const prevSpeakerId = itemIndex > 0 ? track.items[itemIndex - 1]?.speaker : undefined;
                          const nextSpeakerId = itemIndex < track.items.length - 1 ? track.items[itemIndex + 1]?.speaker : undefined;
                          const trackPaddingLeft = speaker.style?.trackPaddingLeft ?? 5;
                          const trackPaddingRight = speaker.style?.trackPaddingRight ?? 5;
                          const bubbleWidth = Math.max(80, trackWidth - trackPaddingLeft - trackPaddingRight);
                          const isBubbleAnimating = item.animationStyle !== 'none' && animationDuration > 0 && currentTime < item.start + 0.001;
                          return (
                            <div key={`${item.contentIndex}`} style={{ display: 'flex', justifyContent: speaker.side === 'right' ? 'flex-end' : 'flex-start', paddingLeft: trackPaddingLeft, paddingRight: trackPaddingRight }}>
                              <ChatMessageBubble
                                item={item.bubbleItem}
                                speaker={speaker}
                                currentTime={isBubbleAnimating ? currentTime : item.start}
                                canvasWidth={trackWidth}
                                layoutScale={layoutScale}
                                chatLayout={props.chatLayout}
                                prevSpeakerId={prevSpeakerId}
                                nextSpeakerId={nextSpeakerId}
                                isLatestVisible={itemIndex === track.items.length - 1}
                                bubbleMaxWidthOverridePx={bubbleWidth}
                                renderInlineImage={renderCompositionInlineImage}
                                renderAvatar={compositionAvatarRenderers[item.speaker]}
                                renderBubble={renderCompositionBubble}
                              />
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : visibleMessageRows.map((row, rowIndex) => {
              const isLatestRow = rowIndex === visibleMessageRows.length - 1;

              const renderRowBubble = (side: 'left' | 'right') => {
                const item = row[side];
                if (!item) return null;
                const speaker = props.speakers[item.speaker];
                if (!speaker) return null;
                const flatIndex = flatVisibleMessages.findIndex((candidate) => candidate?.contentIndex === item.contentIndex);
                const prevSpeakerId = flatIndex > 0 ? flatVisibleMessages[flatIndex - 1]?.speaker : undefined;
                const nextSpeakerId = flatIndex < flatVisibleMessages.length - 1 ? flatVisibleMessages[flatIndex + 1]?.speaker : undefined;

                return (
                  <div
                    key={`${item.contentIndex}-${side}`}
                    style={{
                      flex: '0 1 auto',
                      minWidth: 0,
                      display: 'flex',
                      justifyContent: side === 'left' ? 'flex-start' : 'flex-end',
                      marginLeft: side === 'right' ? 'auto' : undefined,
                    }}
                  >
                    <ChatMessageBubble
                      item={item.bubbleItem}
                      speaker={speaker}
                      currentTime={item.animationStyle !== 'none' && animationDuration > 0 && currentTime < item.start + 0.001 ? currentTime : item.start}
                      canvasWidth={width}
                      layoutScale={layoutScale}
                      chatLayout={props.chatLayout}
                      prevSpeakerId={prevSpeakerId}
                      nextSpeakerId={nextSpeakerId}
                      isLatestVisible={isLatestRow}
                      renderInlineImage={renderCompositionInlineImage}
                      renderAvatar={compositionAvatarRenderers[item.speaker]}
                      renderBubble={renderCompositionBubble}
                    />
                  </div>
                );
              };

              return (
                <div key={`remotion-row-${rowIndex}`} style={{ display: 'flex', alignItems: 'flex-end', width: '100%' }}>
                  {renderRowBubble('left')}
                  {renderRowBubble('right')}
                </div>
              );
            })}
          </div>
        </div>
      </AbsoluteFill>

      {(topAnnotations.length > 0 || bottomAnnotations.length > 0) ? (
        <AbsoluteFill
          style={{
            pointerEvents: 'none',
            paddingTop: 24 * effectiveScale,
            paddingBottom: 24 * effectiveScale,
            paddingLeft: (props.speakers?.ANNOTATION?.style?.annotationFollowGlobalPadding !== false) ? leftPadding : 0,
            paddingRight: (props.speakers?.ANNOTATION?.style?.annotationFollowGlobalPadding !== false) ? rightPadding : 0,
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between'
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 * effectiveScale, alignItems: 'stretch', width: '100%' }}>
            {topAnnotations.map((item) => {
              const isAnnotationAnimating = item.animationStyle !== 'none' && animationDuration > 0 && (currentTime < item.start + 0.001 || currentTime > item.end || item.end < item.start);
              return (
                <ChatAnnotationBubble
                  key={`top-${item.contentIndex}`}
                  item={{ key: `top-${item.contentIndex}`, start: item.start, end: item.end, text: item.text, speakerId: item.speaker }}
                  speaker={props.speakers[item.speaker]}
                  currentTime={isAnnotationAnimating ? currentTime : item.start}
                  layoutScale={layoutScale}
                  chatLayout={props.chatLayout}
                  renderInlineImage={renderCompositionInlineImage}
                />
              );
            })}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 * effectiveScale, alignItems: 'stretch', width: '100%' }}>
            {bottomAnnotations.map((item) => {
              const isAnnotationAnimating = item.animationStyle !== 'none' && animationDuration > 0 && (currentTime < item.start + 0.001 || currentTime > item.end || item.end < item.start);
              return (
                <ChatAnnotationBubble
                  key={`bottom-${item.contentIndex}`}
                  item={{ key: `bottom-${item.contentIndex}`, start: item.start, end: item.end, text: item.text, speakerId: item.speaker }}
                  speaker={props.speakers[item.speaker]}
                  currentTime={isAnnotationAnimating ? currentTime : item.start}
                  layoutScale={layoutScale}
                  chatLayout={props.chatLayout}
                  renderInlineImage={renderCompositionInlineImage}
                />
              );
            })}
          </div>
        </AbsoluteFill>
      ) : null}
      {backgroundSlidesAboveChat.map((slide) => (
        <AbsoluteFill key={`overlay-slide-${slide.id}`}>
          {slide.type === 'audio-viz'
            ? <AudioVizAsset
                slide={slide}
                grid={audioVizGrid}
                currentTime={currentTime}
                canvasWidth={props.dimensions.width || width}
                canvasHeight={props.dimensions.height || height}
                blur={0}
                brightness={1}
                label={slide.name || 'audio visualization'}
              />
            : slide.type === 'text'
            ? renderSlideText({ slide, currentTime, blur: 0, brightness: 1 })
            : renderSlideAsset({
                src: slide.image,
                blur: 0,
                brightness: 1,
                scale: slide.scale ?? 1,
                offsetX: slide.offsetX ?? 0,
                offsetY: slide.offsetY ?? 0,
                rotation: slide.rotation ?? 0,
                opacity: slide.opacity ?? 1,
                imageBorderColor: slide.imageBorderColor || '#FFFFFF',
                imageBorderWidth: slide.imageBorderWidth ?? 0,
                imageShadowColor: slide.imageShadowColor || '#00000066',
                imageShadowSize: slide.imageShadowSize ?? 0,
                intrinsicWidth: slide.intrinsicWidth,
                intrinsicHeight: slide.intrinsicHeight,
                animationStyle: slide.animationStyle || 'fade',
                animationDuration: slide.animationDuration ?? 0.24,
                currentTime,
                start: slide.start,
                end: slide.end,
                fps,
                exportStart: props.exportRange.start,
                width: props.dimensions.width || width,
                height: props.dimensions.height || height,
              })}
        </AbsoluteFill>
      ))}
    </AbsoluteFill>
  );
};
