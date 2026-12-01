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

const signed = (path: string, sig: string) => `https://img${path}?X-Amz-Date=${sig}&X-Amz-Signature=${sig}`;

test('a re-signed URL for the same image does not reload it', () => {
  const { rerender } = render(<RemoteImage src={signed('/a.png', '1')} alt="x" />);
  rerender(<RemoteImage src={signed('/a.png', '2')} alt="x" />);
  expect(screen.getByRole('img', { name: 'x' })).toHaveAttribute('src', signed('/a.png', '1'));
});

test('a broken image asks for a fresh URL once, never loops', () => {
  const onExpired = vi.fn();
  const { rerender } = render(<RemoteImage src={signed('/a.png', '1')} alt="x" onExpired={onExpired} />);
  fireEvent.error(screen.getByRole('img', { name: 'x' }));
  expect(onExpired).toHaveBeenCalledTimes(1);
  // The refetch arrives with a newly signed URL, which is used...
  rerender(<RemoteImage src={signed('/a.png', '2')} alt="x" onExpired={onExpired} />);
  expect(screen.getByRole('img', { name: 'x' })).toHaveAttribute('src', signed('/a.png', '2'));
  // ...and fails too: placeholder, no second refetch.
  fireEvent.error(screen.getByRole('img', { name: 'x' }));
  rerender(<RemoteImage src={signed('/a.png', '3')} alt="x" onExpired={onExpired} />);
  expect(screen.getByTestId('image-placeholder')).toBeInTheDocument();
  expect(onExpired).toHaveBeenCalledTimes(1);
});

test('a different image gets its own attempt', () => {
  const onExpired = vi.fn();
  const { rerender } = render(<RemoteImage src={signed('/a.png', '1')} alt="x" onExpired={onExpired} />);
  fireEvent.error(screen.getByRole('img', { name: 'x' }));
  fireEvent.error(screen.getByRole('img', { name: 'x' }));
  rerender(<RemoteImage src={signed('/b.png', '1')} alt="x" onExpired={onExpired} />);
  expect(screen.getByRole('img', { name: 'x' })).toHaveAttribute('src', signed('/b.png', '1'));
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
