import { describe, it, expect } from 'vitest';
import { cameraErrorMessage } from '../src/camera.js';
import { createFpsMeter } from '../src/fps.js';

describe('camera error messages', () => {
  it('explains a denied permission in plain words', () => {
    expect(cameraErrorMessage({ name: 'NotAllowedError' })).toMatch(/denied/i);
  });
  it('covers no camera, busy camera and http pages', () => {
    expect(cameraErrorMessage({ name: 'NotFoundError' })).toMatch(/No camera/);
    expect(cameraErrorMessage({ name: 'NotReadableError' })).toMatch(/busy/);
    expect(cameraErrorMessage({ name: 'InsecureContext' })).toMatch(/https/);
  });
  it('never throws on unknown errors', () => {
    expect(cameraErrorMessage(undefined)).toMatch(/could not start/);
  });
});

describe('FPS meter', () => {
  it('reports 30 FPS for frames 33.3 ms apart', () => {
    const meter = createFpsMeter();
    for (let i = 0; i <= 30; i++) meter.tick(i * (1000 / 30));
    expect(meter.fps).toBe(30);
  });
  it('drops frames older than the window', () => {
    const meter = createFpsMeter(1000);
    meter.tick(0);
    meter.tick(100);
    meter.tick(5000);
    meter.tick(5100);
    expect(meter.fps).toBe(10);
  });
  it('is 0 before two frames', () => {
    expect(createFpsMeter().fps).toBe(0);
  });
});
