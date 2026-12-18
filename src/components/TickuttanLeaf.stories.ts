// @ts-nocheck
import preview from '../../.storybook/preview';
import TickuttanLeaf from './TickuttanLeaf.astro';

const meta = preview.meta({
  component: TickuttanLeaf,
});

export const Small = meta.story({
  args: { variant: 'sm' },
});

export const Panel = meta.story({
  args: { variant: 'panel' },
});
