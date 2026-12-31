import React, { useEffect, useRef, useState } from 'react';
import { natureAudio } from '../lib/natureAudio';
import { getWallpaperById, isLivingEnvironment } from '../lib/wallpapers';
import type { AnimationQuality, LivingEnvironmentId, WallpaperId } from '../types/study';

interface AmbientBackgroundProps {
  wallpaperId: WallpaperId;
  brightness: number;
  blur: number;
  ambientMotion: boolean;
  reducedMotion: boolean;
  theme: 'light' | 'dark';
  speed?: number;
  lowPower?: boolean;
  quality?: AnimationQuality;
  reflections?: boolean;
}

interface RainDrop {
  x: number;
  y: number;
  len: number;
  speed: number;
  alpha: number;
  layer: number;
}

interface DriftParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  phase: number;
  rot: number;
  rotSpeed: number;
  color: string;
}

interface MistBand {
  x: number;
  yRatio: number;
  widthRatio: number;
  heightRatio: number;
  speed: number;
  alpha: number;
}

interface StarPoint {
  xRatio: number;
  yRatio: number;
  radius: number;
  phase: number;
  speed: number;
}

interface GrassBlade {
  xRatio: number;
  height: number;
  phase: number;
  lean: number;
  alpha: number;
}

const FALLBACK_GRADIENTS: Record<string, string> = {
  peaceful_meadow: 'linear-gradient(180deg, #5d8fb8 0%, #9ac0cc 46%, #4d6b3c 100%)',
  deep_forest: 'linear-gradient(180deg, #1b2f26 0%, #253c2f 55%, #111c16 100%)',
  rainy_forest: 'linear-gradient(180deg, #2b3a40 0%, #1f2e30 58%, #101819 100%)',
  rain_morning: 'linear-gradient(180deg, #3c545c 0%, #2c4347 58%, #162426 100%)',
  rain_heavy: 'linear-gradient(180deg, #1e282d 0%, #162226 58%, #0c1315 100%)',
  rain_thunderstorm: 'linear-gradient(180deg, #121722 0%, #1b2434 52%, #0c1018 100%)',
  rain_evening: 'linear-gradient(180deg, #3b3536 0%, #252c2b 58%, #111615 100%)',
  rain_night: 'linear-gradient(180deg, #091122 0%, #101f32 58%, #070d16 100%)',
  storm_atmosphere: 'linear-gradient(180deg, #161b26 0%, #21293a 50%, #0e131a 100%)',
  mountain_serenity: 'linear-gradient(180deg, #3b536b 0%, #6d8ba3 42%, #1d3c4a 100%)',
  night_forest: 'linear-gradient(180deg, #0b1326 0%, #15243b 55%, #09121a 100%)',
};

const ATMOSPHERIC_TINT: Partial<Record<LivingEnvironmentId, string>> = {
  rainy_forest: 'radial-gradient(ellipse at 50% 25%, rgba(45, 72, 74, 0.14) 0%, rgba(10, 17, 19, 0.38) 100%)',
  rain_morning: 'linear-gradient(180deg, rgba(167, 210, 214, 0.16) 0%, rgba(16, 28, 30, 0.18) 100%)',
  rain_heavy: 'linear-gradient(180deg, rgba(24, 34, 40, 0.28) 0%, rgba(10, 16, 20, 0.42) 100%)',
  rain_thunderstorm: 'linear-gradient(180deg, rgba(10, 14, 24, 0.36) 0%, rgba(8, 12, 22, 0.46) 100%)',
  rain_evening: 'linear-gradient(180deg, rgba(217, 138, 76, 0.18) 0%, rgba(18, 24, 26, 0.36) 100%)',
  rain_night: 'linear-gradient(180deg, rgba(8, 16, 36, 0.34) 0%, rgba(6, 12, 22, 0.44) 100%)',
};

function drawLivingEnvironment(
  canvas: HTMLCanvasElement,
  env: LivingEnvironmentId,
  options: {
    speed: number;
    lowPower: boolean;
    quality: AnimationQuality;
    reflections: boolean;
    theme: 'light' | 'dark';
    shouldAnimate: boolean;
  }
) {
  const ctx = canvas.getContext('2d', { alpha: true });
  if (!ctx) return () => {};

  let rafId = 0;
  let width = 0;
  let height = 0;
  let lastFrame = performance.now();
  let elapsed = 0;
  let lightningAlpha = 0;
  let lightningDecay = 0.88;
  let lightningXRatio = 0.42;
  let nextLightningAt = performance.now() + 8500 + Math.random() * 14000;
  let isTabHidden = document.hidden;

  const isStorm = env === 'storm_atmosphere' || env === 'rain_thunderstorm';
  const isRainScene =
    env === 'rainy_forest' ||
    isStorm ||
    env === 'rain_morning' ||
    env === 'rain_heavy' ||
    env === 'rain_evening' ||
    env === 'rain_night';

  const qualityMult =
    options.lowPower || options.quality === 'low'
      ? 0.48
      : options.quality === 'high'
        ? 1.25
        : 0.9;
  const targetInterval = options.lowPower || options.quality === 'low' ? 1000 / 30 : 1000 / 60;

  let rainDrops: RainDrop[] = [];
  let particles: DriftParticle[] = [];
  let mistBands: MistBand[] = [];
  let stars: StarPoint[] = [];
  let grassBlades: GrassBlade[] = [];

  const resize = () => {
    const dprCap =
      options.lowPower || options.quality === 'low'
        ? 1.0
        : Math.min(window.devicePixelRatio || 1, options.quality === 'high' ? 1.75 : 1.5);
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = Math.max(1, Math.floor(width * dprCap));
    canvas.height = Math.max(1, Math.floor(height * dprCap));
    ctx.setTransform(dprCap, 0, 0, dprCap, 0, 0);
  };

  const seed = () => {
    rainDrops = [];
    particles = [];
    mistBands = [];
    stars = [];
    grassBlades = [];

    if (isRainScene) {
      const baseCount =
        env === 'rain_heavy'
          ? 185
          : isStorm
            ? 170
            : env === 'rainy_forest'
              ? 105
              : env === 'rain_evening'
                ? 95
                : env === 'rain_night'
                  ? 82
                  : 76; // rain_morning
      const count = Math.round(baseCount * qualityMult);

      for (let i = 0; i < count; i++) {
        const layer = Math.random() < 0.45 ? 0 : 1;
        const speedBase =
          env === 'rain_heavy'
            ? 920
            : isStorm
              ? 960
              : env === 'rain_morning'
                ? 560
                : 640;
        rainDrops.push({
          x: Math.random() * width,
          y: Math.random() * height,
          len: layer === 1 ? (env === 'rain_heavy' || isStorm ? 22 : 16) + Math.random() * 18 : 9 + Math.random() * 11,
          speed: layer === 1 ? speedBase + Math.random() * 240 : speedBase * 0.6 + Math.random() * 150,
          alpha:
            layer === 1
              ? env === 'rain_heavy' || isStorm
                ? 0.36
                : 0.25
              : 0.13,
          layer,
        });
      }

      const mistCount = options.lowPower ? 2 : 4;
      for (let i = 0; i < mistCount; i++) {
        mistBands.push({
          x: Math.random() * width,
          yRatio: isStorm ? 0.1 + i * 0.18 : 0.3 + i * 0.15,
          widthRatio: 0.46 + Math.random() * 0.3,
          heightRatio: 0.18 + Math.random() * 0.12,
          speed: (isStorm ? 20 : 10) + Math.random() * 8,
          alpha: env === 'rain_heavy' ? 0.11 : env === 'rain_morning' ? 0.1 : 0.08,
        });
      }

      // Wind-driven leaves in forest rain scenes
      const leafCount = Math.round((env === 'rain_evening' || isStorm ? 16 : 10) * qualityMult);
      for (let i = 0; i < leafCount; i++) {
        particles.push({
          x: Math.random() * width,
          y: Math.random() * height,
          vx: isStorm ? -68 - Math.random() * 45 : -24 - Math.random() * 20,
          vy: 28 + Math.random() * 30,
          size: 3 + Math.random() * 3,
          alpha: 0.24 + Math.random() * 0.2,
          phase: Math.random() * Math.PI * 2,
          rot: Math.random() * Math.PI * 2,
          rotSpeed: (Math.random() - 0.5) * 2.2,
          color: env === 'rain_evening' ? '#b8965d' : '#6f8f66',
        });
      }
    }

    if (env === 'peaceful_meadow') {
      const cloudCount = options.lowPower ? 3 : 5;
      for (let i = 0; i < cloudCount; i++) {
        mistBands.push({
          x: Math.random() * width,
          yRatio: 0.07 + i * 0.065,
          widthRatio: 0.28 + Math.random() * 0.22,
          heightRatio: 0.1 + Math.random() * 0.05,
          speed: 8 + Math.random() * 7,
          alpha: 0.13,
        });
      }
      const seedCount = Math.round(28 * qualityMult);
      for (let i = 0; i < seedCount; i++) {
        particles.push({
          x: Math.random() * width,
          y: Math.random() * height,
          vx: 18 + Math.random() * 24,
          vy: -4 + Math.random() * 12,
          size: 1.5 + Math.random() * 2,
          alpha: 0.28 + Math.random() * 0.35,
          phase: Math.random() * Math.PI * 2,
          rot: 0,
          rotSpeed: 0,
          color: '#fefce8',
        });
      }
      const bladeCount = Math.round(48 * qualityMult);
      for (let i = 0; i < bladeCount; i++) {
        grassBlades.push({
          xRatio: i / bladeCount + Math.random() * 0.015,
          height: 36 + Math.random() * 58,
          phase: Math.random() * Math.PI * 2,
          lean: 0.4 + Math.random() * 0.8,
          alpha: 0.16 + Math.random() * 0.14,
        });
      }
    }

    if (env === 'deep_forest') {
      const mistCount = options.lowPower ? 2 : 3;
      for (let i = 0; i < mistCount; i++) {
        mistBands.push({
          x: Math.random() * width,
          yRatio: 0.56 + i * 0.12,
          widthRatio: 0.5 + Math.random() * 0.3,
          heightRatio: 0.18,
          speed: 6 + Math.random() * 6,
          alpha: 0.07,
        });
      }
      const leafCount = Math.round(26 * qualityMult);
      for (let i = 0; i < leafCount; i++) {
        const isLeaf = i < leafCount * 0.55;
        particles.push({
          x: Math.random() * width,
          y: Math.random() * height,
          vx: isLeaf ? 12 + Math.random() * 18 : 4 + Math.random() * 8,
          vy: isLeaf ? 16 + Math.random() * 22 : -3 + Math.random() * 7,
          size: isLeaf ? 3.5 + Math.random() * 3.5 : 1.5 + Math.random() * 1.5,
          alpha: isLeaf ? 0.25 + Math.random() * 0.22 : 0.2 + Math.random() * 0.35,
          phase: Math.random() * Math.PI * 2,
          rot: Math.random() * Math.PI * 2,
          rotSpeed: isLeaf ? (Math.random() - 0.5) * 1.4 : 0,
          color: isLeaf ? (Math.random() > 0.45 ? '#86a76f' : '#b7a96c') : '#fde68a',
        });
      }
    }

    if (env === 'mountain_serenity') {
      const mistCount = options.lowPower ? 2 : 4;
      for (let i = 0; i < mistCount; i++) {
        mistBands.push({
          x: Math.random() * width,
          yRatio: i < 2 ? 0.14 + i * 0.1 : 0.44 + (i - 2) * 0.08,
          widthRatio: 0.42 + Math.random() * 0.28,
          heightRatio: i < 2 ? 0.11 : 0.12,
          speed: i < 2 ? 5 + Math.random() * 4 : 9 + Math.random() * 5,
          alpha: i < 2 ? 0.09 : 0.11,
        });
      }
    }

    if (env === 'night_forest' || env === 'rain_night') {
      const starCount = Math.round((env === 'rain_night' ? 28 : 70) * qualityMult);
      for (let i = 0; i < starCount; i++) {
        stars.push({
          xRatio: Math.random(),
          yRatio: Math.random() * 0.52,
          radius: 0.6 + Math.random() * 1.25,
          phase: Math.random() * Math.PI * 2,
          speed: 0.7 + Math.random() * 1.4,
        });
      }
      if (env === 'night_forest') {
        const fireflyCount = Math.round(28 * qualityMult);
        for (let i = 0; i < fireflyCount; i++) {
          particles.push({
            x: Math.random() * width,
            y: height * (0.42 + Math.random() * 0.52),
            vx: (Math.random() - 0.5) * 16,
            vy: (Math.random() - 0.5) * 9,
            size: 1.6 + Math.random() * 1.8,
            alpha: 0.35 + Math.random() * 0.5,
            phase: Math.random() * Math.PI * 2,
            rot: 0,
            rotSpeed: 0,
            color: Math.random() > 0.35 ? '#fde047' : '#bef264',
          });
        }
        mistBands.push({
          x: Math.random() * width,
          yRatio: 0.52,
          widthRatio: 0.65,
          heightRatio: 0.16,
          speed: 5,
          alpha: 0.06,
        });
      }
    }
  };

  const drawMistBands = (dt: number, colorRGB: string) => {
    for (const band of mistBands) {
      band.x += band.speed * dt * options.speed;
      const bw = band.widthRatio * width;
      const bh = band.heightRatio * height;
      if (band.x - bw * 0.5 > width) band.x = -bw * 0.5;
      const cy = band.yRatio * height;
      const grad = ctx.createRadialGradient(band.x, cy, bw * 0.05, band.x, cy, bw * 0.55);
      grad.addColorStop(0, `rgba(${colorRGB}, ${band.alpha})`);
      grad.addColorStop(1, `rgba(${colorRGB}, 0)`);
      ctx.save();
      ctx.translate(band.x, cy);
      ctx.scale(1, bh / Math.max(1, bw));
      ctx.translate(-band.x, -cy);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(band.x, cy, bw * 0.55, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  };

  const drawWaterRipples = (waterTopRatio: number, alphaBase: number, lineColor: string) => {
    if (!options.reflections) return;
    ctx.save();
    const waterTop = height * waterTopRatio;
    const lineCount = options.lowPower ? 8 : 16;
    for (let i = 0; i < lineCount; i++) {
      const y = waterTop + ((i + 0.5) / lineCount) * (height - waterTop);
      const shift = Math.sin(elapsed * 0.8 + i * 1.15) * 30;
      const alpha = alphaBase + Math.sin(elapsed * 1.4 + i * 0.75) * (alphaBase * 0.5);
      const w = 85 + (i % 4) * 52;
      const x = ((i * 193) % Math.max(1, width)) + shift;
      ctx.strokeStyle = `rgba(${lineColor}, ${Math.max(0.01, alpha)})`;
      ctx.lineWidth = 1.15;
      ctx.beginPath();
      ctx.moveTo(x - w * 0.5, y);
      ctx.lineTo(x + w * 0.5, y);
      ctx.stroke();
    }
    ctx.restore();
  };

  const renderFrame = (now: number, dt: number) => {
    elapsed += dt * options.speed;
    ctx.clearRect(0, 0, width, height);

    if (env === 'peaceful_meadow') {
      const pulse = 0.08 + Math.sin(elapsed * 0.35) * 0.025;
      const sunGrad = ctx.createRadialGradient(width * 0.82, height * 0.12, 10, width * 0.82, height * 0.12, width * 0.45);
      sunGrad.addColorStop(0, `rgba(255, 247, 205, ${pulse * 1.4})`);
      sunGrad.addColorStop(1, 'rgba(255, 247, 205, 0)');
      ctx.fillStyle = sunGrad;
      ctx.fillRect(0, 0, width, height);

      drawMistBands(dt, '255, 255, 255');

      ctx.save();
      for (const b of grassBlades) {
        const bx = b.xRatio * width;
        const sway = Math.sin(elapsed * 1.15 + b.phase) * 14 * b.lean;
        ctx.strokeStyle = options.theme === 'dark' ? `rgba(116, 158, 92, ${b.alpha * 0.8})` : `rgba(63, 98, 44, ${b.alpha})`;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(bx, height + 4);
        ctx.quadraticCurveTo(bx + sway * 0.45, height - b.height * 0.55, bx + sway, height - b.height);
        ctx.stroke();
      }
      ctx.restore();

      for (const p of particles) {
        p.x += p.vx * dt * options.speed;
        p.y += (p.vy + Math.sin(elapsed * 1.4 + p.phase) * 10) * dt * options.speed;
        if (p.x > width + 20) p.x = -20;
        if (p.y < -20) p.y = height + 20;
        if (p.y > height + 20) p.y = -20;
        ctx.fillStyle = p.color;
        ctx.globalAlpha = p.alpha;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    if (env === 'deep_forest') {
      ctx.save();
      for (let i = 0; i < (options.lowPower ? 2 : 3); i++) {
        const baseX = width * (0.58 + i * 0.14) + Math.sin(elapsed * 0.25 + i * 1.9) * 35;
        const rayAlpha = 0.045 + Math.sin(elapsed * 0.45 + i * 2.1) * 0.018;
        const rayGrad = ctx.createLinearGradient(baseX, 0, baseX - width * 0.26, height * 0.88);
        rayGrad.addColorStop(0, `rgba(255, 236, 179, ${rayAlpha * 1.4})`);
        rayGrad.addColorStop(0.65, `rgba(255, 236, 179, ${rayAlpha * 0.45})`);
        rayGrad.addColorStop(1, 'rgba(255, 236, 179, 0)');
        ctx.fillStyle = rayGrad;
        ctx.beginPath();
        ctx.moveTo(baseX - 38, 0);
        ctx.lineTo(baseX + 54, 0);
        ctx.lineTo(baseX - width * 0.24 + 90, height);
        ctx.lineTo(baseX - width * 0.24 - 60, height);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();

      drawMistBands(dt, '210, 228, 218');

      for (const p of particles) {
        p.x += (p.vx + Math.sin(elapsed * 0.9 + p.phase) * 12) * dt * options.speed;
        p.y += p.vy * dt * options.speed;
        p.rot += p.rotSpeed * dt * options.speed;
        if (p.x > width + 24) p.x = -24;
        if (p.y > height + 24) {
          p.y = -18;
          p.x = Math.random() * width;
        }
        if (p.y < -24) p.y = height + 18;

        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.globalAlpha = p.alpha;
        ctx.fillStyle = p.color;
        if (p.rotSpeed !== 0) {
          ctx.rotate(p.rot);
          ctx.beginPath();
          ctx.ellipse(0, 0, p.size, p.size * 0.45, 0, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.beginPath();
          ctx.arc(0, 0, p.size, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    }

    if (isRainScene) {
      if (env === 'rain_night') {
        for (const s of stars) {
          const twinkle = 0.14 + (Math.sin(elapsed * s.speed + s.phase) * 0.5 + 0.5) * 0.28;
          ctx.fillStyle = `rgba(226, 232, 240, ${twinkle})`;
          ctx.beginPath();
          ctx.arc(s.xRatio * width, s.yRatio * height, s.radius, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      const mistRGB =
        env === 'rain_evening'
          ? '226, 196, 168'
          : isStorm
            ? '158, 176, 206'
            : env === 'rain_morning'
              ? '216, 236, 238'
              : '198, 218, 224';
      drawMistBands(dt, mistRGB);

      // Soft horizon forest fog bloom for atmospheric depth
      const horizonFog = ctx.createLinearGradient(0, height * 0.56, 0, height);
      horizonFog.addColorStop(0, `rgba(${mistRGB}, 0)`);
      horizonFog.addColorStop(0.55, `rgba(${mistRGB}, 0.045)`);
      horizonFog.addColorStop(1, 'rgba(9, 14, 18, 0.18)');
      ctx.fillStyle = horizonFog;
      ctx.fillRect(0, height * 0.56, width, height * 0.44);

      // Subtle rain impact ripples across lower ground/lake plane
      if (env === 'rain_heavy' || env === 'rain_night' || env === 'rain_morning' || env === 'rainy_forest') {
        drawWaterRipples(0.72, env === 'rain_heavy' ? 0.05 : 0.032, '210, 230, 240');
      }

      const windX = isStorm ? -220 : env === 'rain_heavy' ? -155 : -90;
      const slantBase = isStorm ? -10 : env === 'rain_heavy' ? -7 : -4.2;
      ctx.lineCap = 'round';
      for (const drop of rainDrops) {
        drop.x += windX * dt * options.speed * (drop.layer === 1 ? 1 : 0.65);
        drop.y += drop.speed * dt * options.speed;
        if (drop.y > height + 30) {
          drop.y = -drop.len - Math.random() * 40;
          drop.x = Math.random() * (width + 240);
        }
        if (drop.x < -50) drop.x = width + 50;

        const slant = drop.layer === 1 ? slantBase : slantBase * 0.5;
        ctx.strokeStyle =
          env === 'rain_evening'
            ? `rgba(244, 224, 198, ${drop.alpha})`
            : isStorm
              ? `rgba(198, 214, 242, ${drop.alpha})`
              : `rgba(214, 234, 238, ${drop.alpha})`;
        ctx.lineWidth = drop.layer === 1 ? (env === 'rain_heavy' ? 1.25 : 1.05) : 0.7;
        ctx.beginPath();
        ctx.moveTo(drop.x, drop.y);
        ctx.lineTo(drop.x + slant, drop.y + drop.len);
        ctx.stroke();
      }

      // Wind-driven leaves in rain
      for (const p of particles) {
        p.x += (p.vx + Math.sin(elapsed * 1.3 + p.phase) * 14) * dt * options.speed;
        p.y += p.vy * dt * options.speed;
        p.rot += p.rotSpeed * dt * options.speed;
        if (p.x < -30) {
          p.x = width + 25;
          p.y = Math.random() * height * 0.85;
        }
        if (p.y > height + 25) {
          p.y = -20;
          p.x = Math.random() * (width + 120);
        }
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.globalAlpha = p.alpha;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.ellipse(0, 0, p.size, p.size * 0.42, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Simulated distant lightning for thunderstorm presets (ambient only, never live weather)
      if (isStorm) {
        if (now >= nextLightningAt) {
          lightningAlpha = 0.24 + Math.random() * 0.16;
          lightningDecay = 0.87;
          lightningXRatio = 0.2 + Math.random() * 0.6;
          nextLightningAt = now + (10500 + Math.random() * 18000) / Math.max(0.5, options.speed);
          if (Math.random() > 0.45) {
            window.setTimeout(() => {
              if (!isTabHidden) {
                lightningAlpha = Math.max(lightningAlpha, 0.2);
              }
            }, 145);
          }
          window.setTimeout(() => {
            if (!isTabHidden) {
              natureAudio.triggerDistantThunder();
            }
          }, 850 + Math.random() * 1250);
        }

        if (lightningAlpha > 0.008) {
          const flashGrad = ctx.createRadialGradient(
            width * lightningXRatio,
            height * 0.16,
            20,
            width * lightningXRatio,
            height * 0.2,
            width * 0.72
          );
          flashGrad.addColorStop(0, `rgba(219, 234, 254, ${lightningAlpha})`);
          flashGrad.addColorStop(1, 'rgba(147, 197, 253, 0)');
          ctx.fillStyle = flashGrad;
          ctx.fillRect(0, 0, width, height);
          lightningAlpha *= lightningDecay;
        }
      }
    }

    if (env === 'mountain_serenity') {
      drawMistBands(dt, '226, 238, 246');
      drawWaterRipples(0.62, 0.045, '241, 245, 249');
    }

    if (env === 'night_forest') {
      for (const s of stars) {
        const twinkle = 0.25 + (Math.sin(elapsed * s.speed + s.phase) * 0.5 + 0.5) * 0.55;
        ctx.fillStyle = `rgba(241, 245, 249, ${twinkle})`;
        ctx.beginPath();
        ctx.arc(s.xRatio * width, s.yRatio * height, s.radius, 0, Math.PI * 2);
        ctx.fill();
      }
      drawMistBands(dt, '176, 198, 224');
      drawWaterRipples(0.72, 0.032, '198, 218, 245');

      for (const p of particles) {
        p.x += (p.vx + Math.sin(elapsed * 0.7 + p.phase) * 10) * dt * options.speed;
        p.y += (p.vy + Math.cos(elapsed * 0.6 + p.phase * 1.2) * 8) * dt * options.speed;
        if (p.x < -15) p.x = width + 15;
        if (p.x > width + 15) p.x = -15;
        if (p.y < height * 0.35) p.y = height * 0.92;
        if (p.y > height + 10) p.y = height * 0.42;

        const glowPulse = 0.25 + (Math.sin(elapsed * 1.7 + p.phase) * 0.5 + 0.5) * 0.75;
        const r = p.size * 4.5;
        const grad = ctx.createRadialGradient(p.x, p.y, 0.2, p.x, p.y, r);
        grad.addColorStop(0, `rgba(254, 240, 138, ${p.alpha * glowPulse})`);
        grad.addColorStop(1, 'rgba(254, 240, 138, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = p.color;
        ctx.globalAlpha = Math.min(1, p.alpha * glowPulse * 1.1);
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * 0.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      }
    }
  };

  const loop = (now: number) => {
    rafId = window.requestAnimationFrame(loop);
    if (isTabHidden || !options.shouldAnimate) {
      lastFrame = now;
      return;
    }
    const deltaMs = now - lastFrame;
    if (deltaMs < targetInterval) return;
    const dt = Math.min(0.08, deltaMs / 1000);
    lastFrame = now;
    renderFrame(now, dt);
  };

  const handleVisibility = () => {
    isTabHidden = document.hidden;
    lastFrame = performance.now();
  };

  const handleResize = () => {
    resize();
    seed();
    if (!options.shouldAnimate) {
      renderFrame(performance.now(), 0.016);
    }
  };

  resize();
  seed();
  window.addEventListener('resize', handleResize);
  document.addEventListener('visibilitychange', handleVisibility);

  if (options.shouldAnimate) {
    rafId = window.requestAnimationFrame(loop);
  } else {
    renderFrame(performance.now(), 0.016);
  }

  return () => {
    window.cancelAnimationFrame(rafId);
    window.removeEventListener('resize', handleResize);
    document.removeEventListener('visibilitychange', handleVisibility);
    ctx.clearRect(0, 0, width, height);
  };
}

export const AmbientBackground: React.FC<AmbientBackgroundProps> = ({
  wallpaperId,
  brightness,
  blur,
  ambientMotion,
  reducedMotion,
  theme,
  speed = 1,
  lowPower = false,
  quality = 'balanced',
  reflections = true,
}) => {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const [osPrefersReduced, setOsPrefersReduced] = useState(false);
  const [tabHidden, setTabHidden] = useState<boolean>(() =>
    typeof document !== 'undefined' ? document.hidden : false
  );
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const wallpaper = getWallpaperById(wallpaperId);
  const isLiving = isLivingEnvironment(wallpaperId);
  const showImage = Boolean(wallpaper.imageUrl && failedUrl !== wallpaper.imageUrl);
  const shouldAnimate = ambientMotion && !reducedMotion && !osPrefersReduced;

  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!mq) return;
    setOsPrefersReduced(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setOsPrefersReduced(e.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  useEffect(() => {
    const onVisibility = () => setTabHidden(document.hidden);
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !isLiving) return;
    return drawLivingEnvironment(canvas, wallpaperId as LivingEnvironmentId, {
      speed,
      lowPower,
      quality,
      reflections,
      theme,
      shouldAnimate,
    });
  }, [wallpaperId, isLiving, speed, lowPower, quality, reflections, theme, shouldAnimate]);

  if (wallpaperId === 'minimal') {
    return (
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 transition-colors duration-300 bg-[#f4f5f7] dark:bg-[#0d0e11]"
      />
    );
  }

  const scrimOpacity =
    theme === 'dark'
      ? wallpaper.preferredTheme === 'light'
        ? 0.48
        : 0.34
      : wallpaper.preferredTheme === 'dark'
        ? 0.32
        : 0.28;

  const fallbackBg = FALLBACK_GRADIENTS[wallpaperId] ?? (theme === 'dark' ? '#0d0e11' : '#f4f5f7');
  const tintOverlay = isLiving ? ATMOSPHERIC_TINT[wallpaperId as LivingEnvironmentId] : undefined;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden transition-all duration-500"
      style={{ background: fallbackBg }}
    >
      {/* Layer 1: High-resolution nature wallpaper with seamless slow drift */}
      {showImage && (
        <img
          key={wallpaper.imageUrl}
          src={wallpaper.imageUrl!}
          alt=""
          referrerPolicy="no-referrer"
          onError={() => setFailedUrl(wallpaper.imageUrl)}
          className={`focus-scene-enter h-full w-full object-cover transition-[filter] duration-500 ${
            shouldAnimate && !lowPower && !tabHidden ? 'ambient-bg-motion' : 'scale-105'
          }`}
          style={{
            filter: `brightness(${brightness}) blur(${blur}px)`,
            animationDuration: `${Math.round(48 / Math.max(0.5, speed))}s`,
            animationPlayState: tabHidden ? 'paused' : 'running',
            willChange: shouldAnimate && !lowPower && !tabHidden ? 'transform' : 'auto',
          }}
        />
      )}

      {tintOverlay && <div className="absolute inset-0" style={{ background: tintOverlay }} />}

      {/* Layer 1B: Real-time living canvas (rain, mist bands, water ripples, drifting leaves/fireflies) */}
      {isLiving && (
        <canvas
          ref={canvasRef}
          className="absolute inset-0 h-full w-full"
          style={{ opacity: shouldAnimate ? 1 : 0.7 }}
        />
      )}

      {/* Layer 2: Readability scrim tuned to preserve lush forest depth */}
      <div
        className="absolute inset-0 transition-colors duration-300"
        style={{
          background:
            theme === 'dark'
              ? `radial-gradient(circle at 52% 24%, rgba(6, 12, 18, ${Math.max(0.16, scrimOpacity - 0.16)}) 0%, rgba(5, 9, 15, ${Math.min(0.62, scrimOpacity + 0.24)}) 100%)`
              : `radial-gradient(circle at 55% 28%, rgba(244, 245, 247, ${Math.max(0.2, scrimOpacity - 0.08)}) 0%, rgba(236, 239, 244, ${Math.min(0.58, scrimOpacity + 0.14)}) 100%)`,
        }}
      />

      {/* Layer 3: Subtle colourful ambient lighting (cyan, electric blue, violet, emerald) */}
      {theme === 'dark' && (
        <div
          className={`absolute inset-0 ${
            shouldAnimate && !lowPower && !tabHidden ? 'ambient-light-drift' : ''
          }`}
          style={{
            background: [
              'radial-gradient(48% 42% at 14% 12%, rgba(34, 211, 238, 0.13) 0%, transparent 72%)',
              'radial-gradient(44% 40% at 86% 18%, rgba(124, 58, 237, 0.14) 0%, transparent 72%)',
              'radial-gradient(50% 42% at 72% 84%, rgba(49, 94, 234, 0.12) 0%, transparent 74%)',
              'radial-gradient(42% 38% at 24% 86%, rgba(16, 185, 129, 0.09) 0%, transparent 72%)',
            ].join(', '),
            animationPlayState: tabHidden ? 'paused' : 'running',
          }}
        />
      )}
    </div>
  );
};
