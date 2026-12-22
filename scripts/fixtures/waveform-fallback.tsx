import WaveSurfer from 'wavesurfer.js';
import React, { createRef } from 'react';
import { createRoot } from 'react-dom/client';
import { PlayerControls } from '../../src/components/PlayerControls';

function createPcmWaveBlob(seconds = 1) {
  const sampleRate = 8000;
  const sampleCount = sampleRate * seconds;
  const buffer = new ArrayBuffer(44 + sampleCount * 2);
  const view = new DataView(buffer);
  const writeText = (offset: number, value: string) => {
    for (let index = 0; index < value.length; index += 1) {
      view.setUint8(offset + index, value.charCodeAt(index));
    }
  };

  writeText(0, 'RIFF');
  view.setUint32(4, buffer.byteLength - 8, true);
  writeText(8, 'WAVE');
  writeText(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeText(36, 'data');
  view.setUint32(40, sampleCount * 2, true);
  for (let index = 0; index < sampleCount; index += 1) {
    view.setInt16(44 + index * 2, Math.round(Math.sin((index / sampleRate) * Math.PI * 2 * 440) * 24000), true);
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

const waveformFallbackTest = {
  run: async (estimate?: number, tail?: 'subtitle' | 'export') => {
    const originalCreate = WaveSurfer.create;
    let wave: WaveSurfer | undefined;
    WaveSurfer.create = (options) => (wave = originalCreate(options));
    const originalDecode = AudioContext.prototype.decodeAudioData;
    let decodeFailures = 0;
    let fallbackCalls = 0;
    if (!tail) AudioContext.prototype.decodeAudioData = function () {
      decodeFailures += 1;
      return Promise.reject(new DOMException('Synthetic unsupported codec', 'EncodingError'));
    };

    const source = createPcmWaveBlob(tail ? 60 : 1);
    const audioDuration = tail ? 60 : estimate || 1;
    let movedEnd = 0;
    let movedSlide = 0;
    const sourceUrl = URL.createObjectURL(source);
    const audioRef = createRef<HTMLAudioElement>();
    const fallbackSamples = Float32Array.from({ length: 1024 }, (_, index) => Math.sin(index / 10));
    Object.defineProperty(window, 'electron', {
      configurable: true,
      value: {
        generateAudioWaveformSamples: async () => {
          fallbackCalls += 1;
          return { samples: fallbackSamples, durationSeconds: estimate ? 3000.11 : 1 };
        },
      },
    });

    const root = createRoot(document.getElementById('root')!);
    root.render(<>
      <audio ref={audioRef} src={sourceUrl} />
      <PlayerControls
        audioPath={sourceUrl}
        audioBlob={source}
        waveformSourcePath={estimate ? 'synthetic.aac' : 'synthetic.wav'}
        waveformProjectPath={null}
        audioRef={audioRef}
        duration={audioDuration}
        isPlaying={false}
        loop={false}
        playbackRate={1}
        onPlayPause={() => {}}
        onReset={() => {}}
        onSeek={() => {}}
        onLoopChange={() => {}}
        onRateChange={() => {}}
        isDarkMode={false}
        language="en"
        themeColor="#545454"
        secondaryThemeColor="#ed7e96"
        audioVolume={0.8}
        onAudioVolumeChange={() => {}}
        exportRangeStart={0}
        exportRangeEnd={tail === 'export' ? 75 : audioDuration}
        defaultExportStart={0}
        defaultExportEnd={tail === 'subtitle' ? 75 : audioDuration}
        backgroundSlides={tail ? [{ id: 'tail', start: 63, end: 66 }] : []}
        onBackgroundSlidesChange={slides => { movedSlide = slides[0].start; }}
        onExportRangeChange={range => { movedEnd = range.end ?? 0; }}
      />
    </>);

    const startedAt = Date.now();
    let waveform = document.querySelector<HTMLElement>('[title="Click waveform to seek"]');
    while ((!waveform || waveform.style.visibility !== 'visible' || (tail && !document.querySelector('button[aria-expanded]'))) && Date.now() - startedAt < 8000) {
      await new Promise((resolve) => setTimeout(resolve, 50));
      waveform = document.querySelector<HTMLElement>('[title="Click waveform to seek"]');
    }

    const shadowRoot = waveform?.firstElementChild?.shadowRoot;
    const scroll = shadowRoot?.querySelector<HTMLElement>('.scroll');
    const wrapper = shadowRoot?.querySelector<HTMLElement>('.wrapper');
    const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
    if (tail && scroll) {
      document.querySelector<HTMLButtonElement>('button[aria-expanded]')!.click();
      await frame();
      await frame();
      const drag = async (target: HTMLElement, from: number, to: number) => {
        // Synthetic pointer events do not create a browser pointer capture session.
        target.setPointerCapture = () => {};
        const x = (time: number) => scroll.getBoundingClientRect().left + scroll.clientWidth * time / 75;
        target.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: x(from) }));
        await frame();
        window.dispatchEvent(new PointerEvent('pointermove', { clientX: x(to) }));
        window.dispatchEvent(new PointerEvent('pointerup', { clientX: x(to) }));
        await frame();
      };
      await drag(document.querySelector<HTMLElement>('div[style*="cursor: grab;"]')!, 63, 69);
      const handles = document.querySelectorAll<HTMLButtonElement>('button.cursor-ew-resize');
      await drag(handles[handles.length - 1], tail === 'export' ? 75 : 60, 72);
    }
    const result = {
      movedSlide,
      movedEnd,
      waveWidth: wrapper?.clientWidth,
      viewport: scroll?.clientWidth,
      trackWidth: scroll?.scrollWidth,
      waveDuration: wave?.getDuration(),
      decodeFailures,
      fallbackCalls,
      visible: waveform?.style.visibility === 'visible',
      canvasCount: shadowRoot?.querySelectorAll('canvas').length ?? 0,
    };

    if (tail && waveform && scroll) {
      waveform.dispatchEvent(new WheelEvent('wheel', { deltaY: -1 }));
      await frame();
      await frame();
      scroll.scrollLeft = scroll.scrollWidth;
    }
    const zoomedScroll = scroll?.scrollLeft;
    const zoomedWaveWidth = wrapper?.clientWidth;
    WaveSurfer.create = originalCreate;
    root.unmount();
    URL.revokeObjectURL(sourceUrl);
    AudioContext.prototype.decodeAudioData = originalDecode;
    return { ...result, zoomedScroll, zoomedWaveWidth };
  },
};

Object.defineProperty(window, 'PomChatWaveformFallbackTest', {
  configurable: true,
  value: waveformFallbackTest,
});
