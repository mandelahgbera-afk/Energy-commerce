// Stars and the words for what customers say about a drop, shared by the riders board and the tracking page.
export const complaintWords: Record<string, string> = {
  late: 'Came late', rude: 'Rude', asked_money: 'Asked for money', damaged: 'Goods damaged or missing', no_call: 'Didn’t call before coming', never_came: 'Never came', other: 'Something else',
  on_time: 'On time', polite: 'Polite', careful: 'Careful with the goods', called_ahead: 'Called ahead',
};

export function Stars({ value, size = 15 }: { value: number; size?: number }) {
  return (
    <span role="img" aria-label={`${value} out of 5`} style={{ display: 'inline-flex', gap: 1, verticalAlign: '-2px' }}>
      {[1, 2, 3, 4, 5].map((i) => <svg key={i} aria-hidden="true" viewBox="0 0 24 24" width={size} height={size}><path d="M12 2.8l2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17.2l-5.7 3.1 1.2-6.4-4.7-4.4 6.4-.8Z" fill={i <= Math.round(value) ? '#F5A524' : '#E3E7EC'} /></svg>)}
    </span>
  );
}

