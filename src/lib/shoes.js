// Saare joote yahin hain. Naam, daam, line ya rang badalna ho to bas yahi file badlo.
// main = Walk ka paint, sun = pehli screen ka suraj, cut = boot / high / low,
// head = headline, room = andhera kamra, plate = thaali, letters = Line ke bade akshar.
const SHOES = [
  { id: 'robin', name: 'Robin', head: ['Orange', 'turns up.'], line: 'Burnt orange chukka. First one out of bed.', cut: 'boot', price: 11999, main: '#e2561b', sun: '#ffa51f', title: '#ff7a3c', room: '#1d0904', plate: '#e2561b', letters: '#ff7a3a' },
  { id: 'oriole', name: 'Oriole', head: ['Stripes', 'go wild.'], line: 'Tiger stripes and a grippy sole. Not sorry.', cut: 'high', price: 13999, main: '#f07f24', sun: '#ff4d2e', title: '#ff9a3d', room: '#200806', plate: '#f07f24', letters: '#ff8f2e' },
  { id: 'magpie', name: 'Magpie', head: ['White', 'steals it.'], line: 'Navy and white zigzags. Likes shiny things.', cut: 'high', price: 14999, main: '#2c3550', sun: '#f4efe2', title: '#f4efe2', room: '#0c0d13', plate: '#2c3550', letters: '#4b5a86' },
  { id: 'parakeet', name: 'Parakeet', head: ['Teal', 'talks.'], line: 'Teal high-top with a pink streak. Repeats everything.', cut: 'high', price: 9999, main: '#169a90', sun: '#c8ee3a', title: '#4fe0cd', room: '#04161a', plate: '#169a90', letters: '#1fb5a8' },
  { id: 'cardinal', name: 'Cardinal', head: ['Red', 'digs in.'], line: 'Red leather, soft dark collar, clean white sole.', cut: 'boot', price: 15999, main: '#c91a29', sun: '#ff3d8b', title: '#f8434f', room: '#1c0410', plate: '#c91a29', letters: '#d92433' },
  { id: 'starling', name: 'Starling', head: ['Violet', 'shows up.'], line: 'Grey, purple and mint. Changes with the light.', cut: 'high', price: 13499, main: '#8458cc', sun: '#a04bff', title: '#b98cff', room: '#0e0620', plate: '#8458cc', letters: '#9a68ea' },
  { id: 'rook', name: 'Rook', head: ['Boots', 'mean it.'], line: 'Tall, dark and laced to the top. Fears no puddle.', cut: 'boot', price: 17999, main: '#b58a3a', sun: '#12c98a', title: '#2fe0a2', room: '#04140e', plate: '#b58a3a', letters: '#c79a45' },
  { id: 'wren', name: 'Wren', head: ['Khaki', 'sings.'], line: 'Khaki wingtip, coral laces. Small bird, big voice.', cut: 'low', price: 12999, main: '#a89a72', sun: '#17c8c4', title: '#e9d8a6', room: '#071517', plate: '#a89a72', letters: '#e27262' },
  { id: 'jackdaw', name: 'Jackdaw', head: ['Navy', 'laces in.'], line: 'Navy high-top with one eye on your lunch.', cut: 'high', price: 12999, main: '#4a5f9c', sun: '#6f7cff', title: '#8f9bff', room: '#070a1c', plate: '#4a5f9c', letters: '#3fa4f2' },
  { id: 'macaw', name: 'Macaw', head: ['Blue', 'yells.'], line: 'Blue with yellow flames. You will hear it.', cut: 'high', price: 14499, main: '#2b74e6', sun: '#2a7dff', title: '#5b9dff', room: '#040c22', plate: '#2b74e6', letters: '#3c8bff' },
  { id: 'flamingo', name: 'Flamingo', head: ['Pink', 'stays up.'], line: 'Soft pink, white laces. Balances well.', cut: 'high', price: 8999, main: '#ee88a2', sun: '#ff3b3b', title: '#ff9db4', room: '#1f0509', plate: '#ee88a2', letters: '#f58fab' },
  { id: 'jay', name: 'Jay', head: ['Sky', 'runs off.'], line: 'Sky blue. Gone before lunch.', cut: 'low', price: 7999, main: '#66bfe4', sun: '#45b6ff', title: '#86dcff', room: '#041220', plate: '#66bfe4', letters: '#53bdf0' },
  { id: 'raven', name: 'Raven', head: ['Black', 'flies.'], line: 'All black, with real wings. Remembers faces.', cut: 'high', price: 16999, main: '#3a3a40', sun: '#ff2f2f', title: '#ff5148', room: '#150404', plate: '#3a3a40', letters: '#4a4a52' },
];

// Har joote ka apna 3D scan: public/models/<id>.glb aur <id>-lite.glb
SHOES.forEach((s) => { s.model ??= s.id; });

export default SHOES;
export const SIZES = [6, 7, 8, 9, 10, 11];
export const SCREENS = ['Pick', 'Look', 'Line', 'Walk', 'Ball', 'Portraits', 'Stories', 'Nest'];
export const LAYERS = [
  { name: 'Upper', text: ['The part people see.', 'Built to take a knock.'], side: 'left' },
  { name: 'Sock', text: ['The soft bit. The only', 'part your foot meets.'], side: 'right' },
  { name: 'Footbed', text: ['Holds the heel,', 'then the ball, then the toes.'], side: 'left' },
  { name: 'Springs', text: ['Squash on the way down.', 'Push on the way up.'], side: 'right' },
  { name: 'Sole', text: ['Rubber that holds on', 'until you say go.'], side: 'left' },
];
export const FILTERS = {
  everything: { label: 'Everything', test: () => true },
  under: { label: 'Under ₹12,000', test: (s) => s.price < 12000 },
  boot: { label: 'Boots', test: (s) => s.cut === 'boot' },
  high: { label: 'High', test: (s) => s.cut === 'high' },
  low: { label: 'Low', test: (s) => s.cut === 'low' },
};
export const PORTRAITS = [
  { shoe: 'robin', bird: 'Robin', fact: 'A robin will defend its garden all year, singing even in winter to say so.' },
  { shoe: 'flamingo', bird: 'Flamingo', fact: 'Flamingos hatch grey. The pink comes from what they eat.' },
  { shoe: 'macaw', bird: 'Macaw', fact: 'Macaws often pair for life and fly with their wings almost touching.' },
  { shoe: 'cardinal', bird: 'Cardinal', fact: 'Among northern cardinals the females sing too, often from the nest.' },
  { shoe: 'raven', bird: 'Raven', fact: 'Ravens can remember people who treated them unfairly.' },
];
export const rupees = (n) => '₹' + n.toLocaleString('en-IN');
export const byId = (id) => SHOES.findIndex((s) => s.id === id);
