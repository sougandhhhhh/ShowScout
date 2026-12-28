// @ts-nocheck
import ThemeSwitch from './ThemeSwitch.astro';

export default {
  title: 'Components/ThemeSwitch',
  component: ThemeSwitch,
};

export const Light = {
  args: {
    size: 32,
    includeFilters: true,
    mode: 'light',
  },
};

export const Dark = {
  args: {
    size: 32,
    includeFilters: true,
    mode: 'dark',
  },
};

export const NavbarCompact = {
  args: {
    size: 11,
    includeFilters: true,
    mode: 'dark',
  },
};
