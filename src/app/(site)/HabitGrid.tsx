const days = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const habits = [
  { name: 'Walk', completed: [0, 1, 3, 4, 5] },
  { name: 'Read', completed: [0, 1, 2, 3, 5, 6] },
  { name: 'Stretch', completed: [1, 3, 4, 6] },
];

export function HabitGrid() {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', width: '100%', gap: '0.55em', color: '#263d5b' }}>
      <div style={{ display: 'flex', fontSize: '1.4em', lineHeight: 1 }}>This week</div>
      <div style={{ display: 'flex' }}>
        <div style={{ width: '23%' }} />
        {days.map((day, index) => (
          <div key={index} style={{ display: 'flex', justifyContent: 'center', width: '11%' }}>{day}</div>
        ))}
      </div>
      {habits.map(({ name, completed }) => (
        <div key={name} style={{ display: 'flex', alignItems: 'center' }}>
          <div style={{ display: 'flex', width: '23%' }}>{name}</div>
          {days.map((_, index) => (
            <div key={index} style={{ display: 'flex', justifyContent: 'center', width: '11%' }}>
              <div style={{
                display: 'flex', width: '1.1em', height: '1.1em', alignItems: 'center', justifyContent: 'center',
                border: '1px solid #7464ac', borderRadius: '0.18em',
                color: '#473483', backgroundColor: completed.includes(index) ? '#e2dafb' : '#fff',
              }}>
                {completed.includes(index) && <span style={{
                  width: '0.45em', height: '0.23em', borderLeft: '2px solid #473483',
                  borderBottom: '2px solid #473483', transform: 'rotate(-45deg) translateY(-1px)',
                }} />}
              </div>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
