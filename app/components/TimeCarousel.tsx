'use client';

import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import { useLanguage } from './LanguageContext';
import { useTeaSession } from './TeaSessionContext';

interface TimeCarouselProps {
  value: number;
  onChange: (value: number) => void;
}

interface TimeWheelProps {
  ariaLabel: string;
  max: number;
  step: number;
  unit: '\u2032' | '\u2033';
  value: number;
  onStep: (steps: number) => void;
  onSet: (value: number) => void;
}

interface PointerDragState {
  pointerId: number;
  startY: number;
  startPosition: number;
  spacing: number;
  stepDistance: number;
  visibleIndex: number | null;
}

const INPUT_STEP_RATIO = 0.4;
const MIN_INPUT_STEP_PX = 48;
const WHEEL_LINE_PX = 20;
const WHEEL_IDLE_RESET_MS = 180;
const SWIPE_SETTLE_MS = 360;

const getInputStepDistance = (height: number) =>
  Math.max(MIN_INPUT_STEP_PX, height * INPUT_STEP_RATIO);

const padTimePart = (value: number) => value.toString().padStart(2, '0');
const wrap = (value: number, range: number) => ((value % range) + range) % range;

function addNumber(reel: HTMLElement, value: number, index: number, spacing: number) {
  const item = reel.querySelector<HTMLElement>(`[data-index="${index}"]`) ?? document.createElement('span');
  item.className = 'time-wheel-number';
  item.dataset.index = String(index);
  item.textContent = padTimePart(value);
  item.style.top = `calc(50% + ${index * spacing}px)`;
  if (!item.parentNode) reel.appendChild(item);
}

const reelOffset = (reel: HTMLElement) => {
  const transform = getComputedStyle(reel).transform;
  return transform === 'none' ? 0 : new DOMMatrixReadOnly(transform).m42;
};

const prefersReducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

function TimeWheel({
  ariaLabel,
  max,
  step,
  unit,
  value,
  onStep,
  onSet,
}: TimeWheelProps) {
  const wheelRef = useRef<HTMLDivElement>(null);
  const pointerDragRef = useRef<PointerDragState | null>(null);
  const wheelDistanceRef = useRef(0);
  const wheelResetRef = useRef<number | null>(null);
  const reelRef = useRef<HTMLSpanElement>(null);
  const reelStateRef = useRef<{ value: number; index: number; animation: Animation | null } | null>(null);

  const resetReel = useCallback((reel: HTMLElement, value: number) => {
    reel.replaceChildren();
    reel.style.transform = 'translateY(0px)';
    addNumber(reel, value, 0, 0);
    reelStateRef.current = { value, index: 0, animation: null };
  }, []);

  useLayoutEffect(() => {
    const reel = reelRef.current;
    if (!reel) return;

    const state = reelStateRef.current;
    if (!state) {
      resetReel(reel, value);
      return;
    }
    if (value === state.value) return;

    const range = max + step;
    const forward = (value - state.value + range) % range;
    const backward = (state.value - value + range) % range;
    const spacing = (wheelRef.current?.clientHeight ?? 0) * 0.7;
    pointerDragRef.current = null;
    if ((forward !== step && backward !== step) || !spacing || prefersReducedMotion() || typeof reel.animate !== 'function' || Math.abs(state.index) > 20) {
      state.animation?.cancel();
      resetReel(reel, value);
      return;
    }

    const currentOffset = reelOffset(reel);
    state.animation?.cancel();
    const nextIndex = state.index + (forward === step ? 1 : -1);
    const targetOffset = -nextIndex * spacing;
    addNumber(reel, value, nextIndex, spacing);
    reel.style.transform = `translateY(${targetOffset}px)`;
    const animation = reel.animate(
      [{ transform: `translateY(${currentOffset}px)` }, { transform: `translateY(${targetOffset}px)` }],
      { duration: 280, easing: 'cubic-bezier(0.22, 0.75, 0.25, 1)' },
    );
    reelStateRef.current = { value, index: nextIndex, animation };
    animation.onfinish = () => {
      if (reelStateRef.current?.animation === animation) resetReel(reel, value);
    };
  }, [max, resetReel, step, value]);

  useEffect(() => () => reelStateRef.current?.animation?.cancel(), []);

  useEffect(() => {
    const wheel = wheelRef.current;
    if (!wheel) return;

    const handleWheel = (event: WheelEvent) => {
      if (event.deltaY === 0) return;

      event.preventDefault();
      event.stopPropagation();

      const stepDistance = getInputStepDistance(wheel.clientHeight);
      const multiplier = event.deltaMode === WheelEvent.DOM_DELTA_LINE
        ? WHEEL_LINE_PX
        : event.deltaMode === WheelEvent.DOM_DELTA_PAGE
          ? wheel.clientHeight
          : 1;
      const normalizedDelta = Math.sign(event.deltaY)
        * Math.min(Math.abs(event.deltaY * multiplier), stepDistance);

      if (
        wheelDistanceRef.current !== 0
        && Math.sign(wheelDistanceRef.current) !== Math.sign(normalizedDelta)
      ) {
        wheelDistanceRef.current = 0;
      }

      wheelDistanceRef.current += normalizedDelta;

      if (Math.abs(wheelDistanceRef.current) >= stepDistance) {
        onStep(wheelDistanceRef.current > 0 ? 1 : -1);
        wheelDistanceRef.current = 0;
      }

      if (wheelResetRef.current !== null) {
        window.clearTimeout(wheelResetRef.current);
      }
      wheelResetRef.current = window.setTimeout(() => {
        wheelDistanceRef.current = 0;
        wheelResetRef.current = null;
      }, WHEEL_IDLE_RESET_MS);
    };

    wheel.addEventListener('wheel', handleWheel, { passive: false });

    return () => {
      wheel.removeEventListener('wheel', handleWheel);
      if (wheelResetRef.current !== null) {
        window.clearTimeout(wheelResetRef.current);
      }
    };
  }, [onStep]);

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    const reel = reelRef.current;
    const state = reelStateRef.current;
    if (!reel || !state || pointerDragRef.current || (event.pointerType === 'mouse' && event.button !== 0)) return;

    const height = event.currentTarget.clientHeight;
    const spacing = prefersReducedMotion() || typeof reel.animate !== 'function' ? 0 : height * 0.7;
    const startPosition = state.animation && spacing ? -reelOffset(reel) / spacing - state.index : 0;
    state.animation?.cancel();
    state.animation = null;
    event.currentTarget.setPointerCapture(event.pointerId);
    pointerDragRef.current = {
      pointerId: event.pointerId,
      startY: event.clientY,
      startPosition,
      spacing,
      stepDistance: getInputStepDistance(height),
      visibleIndex: null,
    };
    if (startPosition) showDragPosition(reel, state, pointerDragRef.current, startPosition);
  };

  const showDragPosition = (
    reel: HTMLElement,
    state: { value: number; index: number },
    drag: PointerDragState,
    position: number,
  ) => {
    const center = Math.round(position) + state.index;
    if (drag.visibleIndex !== center) {
      for (const item of reel.querySelectorAll<HTMLElement>('[data-index]')) {
        const index = Number(item.dataset.index);
        if (index < center - 1 || index > center + 1) item.remove();
      }
      for (let index = center - 1; index <= center + 1; index++) {
        const number = wrap(state.value + (index - state.index) * step, max + step);
        addNumber(reel, number, index, drag.spacing);
      }
      drag.visibleIndex = center;
    }
    reel.style.transform = `translateY(${-(position + state.index) * drag.spacing}px)`;
  };

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const drag = pointerDragRef.current;
    const reel = reelRef.current;
    const state = reelStateRef.current;
    if (!drag || drag.pointerId !== event.pointerId || !drag.spacing || !reel || !state) return;

    event.preventDefault();
    const position = drag.startPosition + (drag.startY - event.clientY) / drag.stepDistance;
    showDragPosition(reel, state, drag, position);
  };

  const finishPointerDrag = (event: PointerEvent<HTMLDivElement>) => {
    const drag = pointerDragRef.current;
    const reel = reelRef.current;
    const state = reelStateRef.current;
    if (!drag || drag.pointerId !== event.pointerId || !reel || !state) return;

    pointerDragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    if (event.type !== 'pointerup') {
      resetReel(reel, state.value);
      return;
    }

    const distance = (drag.startY - event.clientY) / drag.stepDistance;
    const position = drag.startPosition + distance;
    const steps = distance === 0 ? 0 : Math.sign(position) * Math.round(Math.abs(position));
    const nextValue = wrap(state.value + steps * step, max + step);
    const nextIndex = state.index + steps;
    if (!drag.spacing || position === steps) {
      resetReel(reel, nextValue);
    } else {
      showDragPosition(reel, state, drag, position);
      addNumber(reel, nextValue, nextIndex, drag.spacing);
      const offset = reel.style.transform;
      reel.style.transform = `translateY(${-nextIndex * drag.spacing}px)`;
      const animation = reel.animate(
        [{ transform: offset }, { transform: reel.style.transform }],
        { duration: SWIPE_SETTLE_MS, easing: 'cubic-bezier(0.25, 0.65, 0.3, 1)' },
      );
      reelStateRef.current = { value: nextValue, index: nextIndex, animation };
      animation.onfinish = () => {
        if (reelStateRef.current?.animation === animation) resetReel(reel, nextValue);
      };
    }
    if (steps) onStep(steps);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const direction = event.key === 'ArrowUp' || event.key === 'ArrowRight'
      ? 1
      : event.key === 'ArrowDown' || event.key === 'ArrowLeft'
        ? -1
        : 0;

    if (direction !== 0) {
      event.preventDefault();
      onStep(direction);
      return;
    }

    if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      onSet(event.key === 'Home' ? 0 : max);
    }
  };

  return (
    <div
      ref={wheelRef}
      className="time-wheel"
      role="spinbutton"
      aria-label={ariaLabel}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={value}
      aria-valuetext={`${padTimePart(value)} ${ariaLabel}`}
      tabIndex={0}
      onKeyDown={handleKeyDown}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={finishPointerDrag}
      onPointerCancel={finishPointerDrag}
      onLostPointerCapture={finishPointerDrag}
    >
      <span className="time-wheel-value" aria-hidden="true">
        <span className="time-wheel-window"><span className="time-wheel-reel" ref={reelRef} /></span>
        <span className="time-wheel-unit">{unit}</span>
      </span>
    </div>
  );
}

export default function TimeCarousel({ value, onChange }: TimeCarouselProps) {
  const { t } = useLanguage();
  const { secondsStep } = useTeaSession();
  const valueRef = useRef(value);

  useEffect(() => {
    valueRef.current = value;
  }, [value]);

  const commitValue = useCallback((minutes: number, seconds: number) => {
    const nextValue = minutes * 60 + seconds;
    valueRef.current = nextValue;
    onChange(nextValue);
  }, [onChange]);

  const stepMinutes = useCallback((steps: number) => {
    const currentMinutes = Math.floor(valueRef.current / 60);
    const currentSeconds = valueRef.current % 60;
    commitValue(wrap(currentMinutes + steps, 60), currentSeconds);
  }, [commitValue]);

  const stepSeconds = useCallback((steps: number) => {
    const total = wrap(valueRef.current + steps * secondsStep, 60 * 60);
    commitValue(Math.floor(total / 60), total % 60);
  }, [commitValue, secondsStep]);

  const setMinutes = useCallback((minutes: number) => {
    commitValue(minutes, valueRef.current % 60);
  }, [commitValue]);

  const setSeconds = useCallback((seconds: number) => {
    commitValue(Math.floor(valueRef.current / 60), seconds);
  }, [commitValue]);

  const minutes = Math.floor(value / 60);
  const seconds = value % 60;

  return (
    <div className="time-carousel-shell">
      <span id="brew-time-label" className="time-carousel-label">{t('brewTime')}</span>
      <div className="time-wheel-picker" role="group" aria-labelledby="brew-time-label">
        <TimeWheel
          ariaLabel={t('minutes')}
          max={59}
          step={1}
          unit={'\u2032'}
          value={minutes}
          onStep={stepMinutes}
          onSet={setMinutes}
        />
        <TimeWheel
          ariaLabel={t('seconds')}
          max={60 - secondsStep}
          step={secondsStep}
          unit={'\u2033'}
          value={seconds}
          onStep={stepSeconds}
          onSet={setSeconds}
        />
      </div>
    </div>
  );
}
