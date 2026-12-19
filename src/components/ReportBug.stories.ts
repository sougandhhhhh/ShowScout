// @ts-nocheck
import preview from '../../.storybook/preview';
import ReportBug from './ReportBug.astro';

const meta = preview.meta({
  component: ReportBug,
});

export const Default = meta.story({
  name: 'Trigger Button',
});
