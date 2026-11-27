const animals = [
  'Fox', 'Panda', 'Robot', 'Alien', 'Octopus', 'Frog', 'Penguin', 'Dinosaur', 'Blowfish', 'Cat',
  'Monkey', 'Owl', 'Classic character', 'Dragon', 'Unicorn', 'Tropical fish', 'Koala', 'Bear', 'Rabbit', 'Tiger',
  'Lion', 'Dog', 'Pig', 'Mouse', 'Chick', 'Hamster', 'Wolf', 'Honeybee', 'Butterfly', 'Raccoon',
] as const
export const characterNames = [...animals, 'Happy face', 'Nerd face', 'Sunglasses', 'Star-struck', 'Party face',
  'Thinking face', 'Astronaut', 'Artist', 'Scientist', 'Technologist', 'Person', 'Dancing man', 'Dancing woman',
  'Raised hand', 'Laughing face'] as const
export const characterGroups = [
  { label: 'Animals', ids: animals.map((_, id) => id).filter((id) => ![2, 3, 12].includes(id)) },
  { label: 'Faces', ids: [2, 3, 30, 31, 32, 33, 34, 35, 44] },
  { label: 'People', ids: [36, 37, 38, 39, 40] },
  { label: 'Dance & gestures', ids: [41, 42, 43] },
] as const
export const selectableCharacters = characterGroups.flatMap((group): readonly number[] => group.ids)
export const characterIsSelectable = (id: number) => selectableCharacters.includes(id)
export const characterImage = (id: number) => '/assets/emoji/' + (id === 12 ? 30 : characterIsSelectable(id) ? id : 0) + '.png'
