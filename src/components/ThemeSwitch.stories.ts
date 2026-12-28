// @ts-nocheck
import ThemeSwitch from './ThemeSwitch.astro';

export default {
  title: 'Components/ThemeSwitch',
  component: ThemeSwitch,
};

export const Light = {
  args: {
    scale: 1,
    mode: 'light',
  },
};

export const Dark = {
  args: {
    scale: 1,
    mode: 'dark',
  },
};

export const NavbarCompact = {
  args: {
    scale: 0.85,
    mode: 'dark',
  },
};
