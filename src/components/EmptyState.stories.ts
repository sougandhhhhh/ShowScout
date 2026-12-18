import type { Meta, StoryObj } from '@storybook-astro/framework';
import EmptyState from './EmptyState.astro';

const meta = {
  title: 'Components/EmptyState',
  component: EmptyState,
} satisfies Meta<typeof EmptyState>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: {
    title: 'No shows in this town today',
    description: 'Try switching to a nearby Kerala district to see live schedules.',
  },
};
