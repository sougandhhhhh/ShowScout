// @ts-nocheck
import preview from '../../.storybook/preview';
import NoiseBackground from './NoiseBackground.astro';

const meta = preview.meta({
  component: NoiseBackground,
});

export const LightTheme = meta.story({
  name: 'Light Theme',
  beforeEach: () => {
    document.documentElement.classList.remove('dark');
    document.documentElement.dataset.theme = 'light';
  },
});

export const DarkTheme = meta.story({
  name: 'Dark Theme',
  beforeEach: () => {
    document.documentElement.classList.add('dark');
    document.documentElement.dataset.theme = 'dark';
  },
});
