import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

type TooltipPlacement = 'top' | 'bottom' | 'right-top';

interface TooltipProps {
  content: string;
  children: React.ReactNode;
  placement?: TooltipPlacement;
  width?: number | 'max-content';
  backgroundColor: string;
  borderColor: string;
  textColor: string;
  className?: string;
  delayMs?: number;
  preserveWhitespace?: boolean;
  onlyWhenTruncated?: boolean;
  maxHeight?: number | string;
}

type SlidingTooltipBarProps = Pick<TooltipProps, 'children' | 'className' | 'backgroundColor' | 'borderColor' | 'textColor'> & {
  label: string;
  style: React.CSSProperties;
};

export function SlidingTooltipBar({ children, label, className, style, backgroundColor, borderColor, textColor }: SlidingTooltipBarProps) {
  const [button, setButton] = useState<HTMLButtonElement | null>(null);
  const [text, setText] = useState('');
  const content = useRef<HTMLSpanElement>(null);
  const [bounds, setBounds] = useState<React.CSSProperties | null>(null);

  const show = (target: Element) => {
    const next = target.closest('button');
    if (!next || next === button) return;
    setButton(next);
    setText(next.ariaLabel ?? '');
  };
  const hide = () => {
    setButton(null);
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) setText('');
  };

  useLayoutEffect(() => {
    if (!button) return;
    const observer = new MutationObserver(() => setText(button.ariaLabel ?? ''));
    observer.observe(button, { attributes: true, attributeFilter: ['aria-label'] });
    return () => observer.disconnect();
  }, [button]);

  useLayoutEffect(() => {
    const node = content.current;
    if (!button || !node) return;
    const position = () => {
      const rect = button.getBoundingClientRect();
      const width = node.offsetWidth + 2;
      const left = Math.max(12, Math.min(rect.left + (rect.width - width) / 2, window.innerWidth - width - 12));
      setBounds({ left, width, bottom: window.innerHeight - rect.top + 8 });
    };
    position();
    window.addEventListener('resize', position);
    return () => window.removeEventListener('resize', position);
  }, [button, text]);

  return (
    <div role="group" aria-label={label} className={className} style={style}
      onMouseOver={event => show(event.target as Element)}
      onMouseLeave={hide}
      onFocus={event => show(event.target)}
      onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) hide(); }}
    >
      {children}
      {text && createPortal(
        <span aria-hidden="true" className="sliding-tooltip" data-visible={!!button && !!bounds}
          onTransitionEnd={event => {
            if (!button && event.propertyName === 'visibility') {
              setText('');
              setBounds(null);
            }
          }}
          style={{ ...bounds, backgroundColor, borderColor, color: textColor }}>
          <span ref={content}>{text}</span>
        </span>, document.body
      )}
    </div>
  );
}

export function Tooltip({
  content,
  children,
  placement = 'top',
  width = 224,
  backgroundColor,
  borderColor,
  textColor,
  className = '',
  delayMs = 0,
  preserveWhitespace = false,
  onlyWhenTruncated = false,
  maxHeight
}: TooltipProps) {
  const triggerRef = useRef<HTMLSpanElement | null>(null);
  const tooltipRef = useRef<HTMLSpanElement | null>(null);
  const [visible, setVisible] = useState(false);
  const [coords, setCoords] = useState<{ left: number; top: number }>({ left: 0, top: 0 });
  const showTimerRef = useRef<number | null>(null);

  const clearShowTimer = () => {
    if (showTimerRef.current !== null) {
      window.clearTimeout(showTimerRef.current);
      showTimerRef.current = null;
    }
  };

  const isTriggerTruncated = () => {
    if (!onlyWhenTruncated) {
      return true;
    }
    const trigger = triggerRef.current;
    if (!trigger) {
      return false;
    }
    const target = (trigger.firstElementChild as HTMLElement | null) ?? trigger;
    return target.scrollWidth > target.clientWidth + 1 || target.scrollHeight > target.clientHeight + 1;
  };

  const scheduleShow = () => {
    clearShowTimer();
    if (!isTriggerTruncated()) {
      return;
    }
    if (delayMs <= 0) {
      setVisible(true);
      return;
    }
    showTimerRef.current = window.setTimeout(() => {
      showTimerRef.current = null;
      if (isTriggerTruncated()) {
        setVisible(true);
      }
    }, delayMs);
  };

  useEffect(() => () => {
    if (showTimerRef.current !== null) {
      window.clearTimeout(showTimerRef.current);
    }
  }, []);

  useLayoutEffect(() => {
    if (!visible || !triggerRef.current || !tooltipRef.current) {
      return;
    }

    const margin = 12;
    const gap = 8;
    const triggerRect = triggerRef.current.getBoundingClientRect();
    const tooltipRect = tooltipRef.current.getBoundingClientRect();

    let left = 0;
    let top = 0;

    if (placement === 'bottom') {
      left = triggerRect.left + triggerRect.width / 2 - tooltipRect.width / 2;
      top = triggerRect.bottom + gap;
      if (top + tooltipRect.height > window.innerHeight - margin) {
        top = triggerRect.top - tooltipRect.height - gap;
      }
    } else if (placement === 'right-top') {
      left = triggerRect.right + gap;
      top = triggerRect.top - tooltipRect.height + triggerRect.height;
      if (left + tooltipRect.width > window.innerWidth - margin) {
        left = triggerRect.left - tooltipRect.width - gap;
      }
      if (top < margin) {
        top = margin;
      }
    } else {
      left = triggerRect.left + triggerRect.width / 2 - tooltipRect.width / 2;
      top = triggerRect.top - tooltipRect.height - gap;
      if (top < margin) {
        top = triggerRect.bottom + gap;
      }
    }

    left = Math.max(margin, Math.min(left, window.innerWidth - tooltipRect.width - margin));
    top = Math.max(margin, Math.min(top, window.innerHeight - tooltipRect.height - margin));

    setCoords((previous) => previous.left === left && previous.top === top ? previous : { left, top });
  }, [visible, placement, width, content]);

  return (
    <span
      ref={triggerRef}
      className={`m-0 ${className}`}
      onMouseEnter={scheduleShow}
      onMouseLeave={() => {
        clearShowTimer();
        setVisible(false);
      }}
      onFocus={() => {
        clearShowTimer();
        if (isTriggerTruncated()) {
          setVisible(true);
        }
      }}
      onBlur={() => {
        clearShowTimer();
        setVisible(false);
      }}
    >
      {children}
      {visible && typeof document !== 'undefined' ? createPortal(
        <span
          ref={tooltipRef}
          style={{
            position: 'fixed',
            left: coords.left,
            top: coords.top,
            width,
            maxWidth: 'calc(100vw - 24px)',
            pointerEvents: 'none',
            zIndex: 9999,
            border: `1px solid ${borderColor}`,
            backgroundColor,
            color: textColor,
            maxHeight,
            overflow: maxHeight !== undefined ? 'hidden' : undefined,
            boxShadow: '0 10px 24px rgba(0, 0, 0, 0.18)',
            borderRadius: 12,
            padding: '10px 12px',
            fontSize: 11,
            lineHeight: 1.45,
            fontWeight: 400,
            whiteSpace: preserveWhitespace ? 'pre-wrap' : 'normal',
            overflowWrap: 'anywhere'
          }}
        >
          {content}
        </span>,
        document.body
      ) : null}
    </span>
  );
}
