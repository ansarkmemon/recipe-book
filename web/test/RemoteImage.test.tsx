import { fireEvent, render, screen } from '@testing-library/react';
import { NetworkError } from '../src/api/client';
import { ErrorState } from '../src/components/ErrorState';
import { RemoteImage } from '../src/components/RemoteImage';

test('RemoteImage calls onExpired once, then shows placeholder', () => {
  const onExpired = vi.fn();
  render(<RemoteImage src="https://img/a.png" alt="Shakshuka" onExpired={onExpired} />);
  fireEvent.error(screen.getByRole('img', { name: 'Shakshuka' }));
  expect(onExpired).toHaveBeenCalledTimes(1);
  fireEvent.error(screen.getByRole('img', { name: 'Shakshuka' }));
  expect(onExpired).toHaveBeenCalledTimes(1);
  expect(screen.getByTestId('image-placeholder')).toBeInTheDocument();
});

test('RemoteImage retries afresh when src changes', () => {
  const onExpired = vi.fn();
  const { rerender } = render(<RemoteImage src="https://img/a.png" alt="x" onExpired={onExpired} />);
  fireEvent.error(screen.getByRole('img', { name: 'x' }));
  fireEvent.error(screen.getByRole('img', { name: 'x' }));
  rerender(<RemoteImage src="https://img/a.png?fresh" alt="x" onExpired={onExpired} />);
  expect(screen.queryByTestId('image-placeholder')).not.toBeInTheDocument();
  fireEvent.error(screen.getByRole('img', { name: 'x' }));
  expect(onExpired).toHaveBeenCalledTimes(2);
});

test('RemoteImage with null src shows placeholder', () => {
  render(<RemoteImage src={null} alt="x" />);
  expect(screen.getByTestId('image-placeholder')).toBeInTheDocument();
});

test('ErrorState shows the Tailscale message for NetworkError and retries', () => {
  const onRetry = vi.fn();
  render(<ErrorState error={new NetworkError('Load failed')} onRetry={onRetry} />);
  expect(screen.getByText("Can't reach your recipe book. Is Tailscale on?")).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(onRetry).toHaveBeenCalled();
});

test('ErrorState shows the API message otherwise', () => {
  render(<ErrorState error={new Error('Recipe not found')} onRetry={() => {}} />);
  expect(screen.getByText('Recipe not found')).toBeInTheDocument();
});
