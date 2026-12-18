// @ts-nocheck
import EmptyState from './EmptyState.astro';

export default {
  title: 'Components/EmptyState',
  component: EmptyState,
};

export const Default = {
  args: {
    title: 'No shows in this town today',
    description: 'Try switching to a nearby Kerala district to see live schedules.',
  },
};
