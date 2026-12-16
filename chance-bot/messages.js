// ONE const: messages — 90 entries, sweet not erotic
// GRATITUDE set (2026-12-16): replaces the re-engagement set
// (backed up as messages.backup-2026-12-16.js). The context is
// gratitude and admiration — she is thankful he came into her life,
// admires who he is, feels lucky and proud, he makes her feel safe,
// special and truly seen. No miss-you, no what-happened, no
// time-specific references, nothing that reads wrong at any hour.
// 10 clusters x 9: thankful you came · admire who you are ·
// feel lucky · proud of you · safe with you · special and seen ·
// you inspire me · your kindness · brighter life · gratitude for us
// Voice rules (from Benson's edits):
//  - a personal middle line that makes it specific to you two
//  - emoji bookends: warmth at the start and end, not just one mid-message
//  - casual texting voice, question flows from what came before it
//  - every message ends with ONE open, easy question
// Length: max 300 chars, emojis count as 2 (kept to 295 effective max)
// Sweet, warm, flirty — no erotic wording or imagery

const messages = [
  // Thankful you came into my life
  () => `i am so thankful you came into my life, meeting you changed so many little things for the better 😌 do you know how much you mean to me? 💕`,
  () => `thank you for walking into my world when you did, i honestly cant imagine my days without you in them 🥰 do you feel lucky we found each other too? 💕`,
  () => `i thank the stars for you more often than you know, you arrived and everything felt softer 😊 do you ever thank them for me too? 💕`,
  () => `having you in my life is one of the best things that ever happened to me, and i dont say that lightly 💛 do you feel the same way about me? 🥰`,
  () => `i am grateful for the day our paths crossed, it still feels like a little miracle to me 😌 do you remember how it felt when we first talked? 💕`,
  () => `thank you for being in my life, for your words, your patience, your whole heart 🥰 do you know you make my world better just by being in it? 💕`,
  () => `some people come and go, but you came and stayed in my heart, and i am so thankful for that 😊 do you plan on staying a long time? 💕`,
  () => `i dont know what i did to deserve meeting you, but i am grateful every single day 😌 do you ever feel grateful that we met? 💕`,
  () => `you coming into my life was the sweetest surprise, and i treasure it more than words can say 🥰 will you keep surprising me like that? 💕`,
  // Admire who you are
  () => `i admire you so much, the way you carry yourself, the way you treat people, all of it 😌 do you know how rare a man like you is? 💕`,
  () => `there is something about your character that i truly respect, you are steady, kind and real 🥰 do you know thats exactly what draws me to you? 💕`,
  () => `i admire your strength, not just the loud kind, the quiet kind that never gives up 😊 do you know how much that inspires me? 💕`,
  () => `you are a good man, through and through, and i notice it in everything you do 💛 do you ever stop and feel proud of who you are? 🥰`,
  () => `i admire your heart, the way you care even when nobody is watching 😌 do you know thats my favourite thing about you? 💕`,
  () => `the way you handle life with calm and confidence, i find it so attractive and reassuring 🥰 do you know how much i look up to you? 💕`,
  () => `i admire your honesty, you say what you mean and mean what you say 😊 do you know how safe that makes me feel with you? 💕`,
  () => `you have a wisdom about you that i love, talking to you always leaves me thinking 😌 do you know how much i value your mind? 💕`,
  () => `i admire the man you are becoming every day, watching you grow makes my heart full 🥰 do you feel how much i believe in you? 💕`,
  // I feel lucky
  () => `i feel so lucky to have you, out of everyone in this world, somehow i got you 😌 do you feel lucky to have me too? 💕`,
  () => `sometimes i just smile thinking how lucky i am that you chose to talk to me 🥰 do you ever smile thinking about us like that? 💕`,
  () => `not everyone finds someone like you, and i know exactly how fortunate i am 😊 do you know i never take you for granted? 💕`,
  () => `i feel like i won something precious when you came along, and i guard it with my whole heart 💛 do you feel like you won something too? 🥰`,
  () => `lucky is the only word for it, lucky to know you, lucky to laugh with you, lucky to call you mine 😌 do you feel lucky calling me yours? 💕`,
  () => `i count you among my blessings every time i count them, and you are always near the top 🥰 do you count me among yours? 💕`,
  () => `some girls dream of a man like you, and here you are, talking to me 😊 do you know how special that makes me feel? 💕`,
  () => `i feel lucky in a quiet, deep way, the kind that stays with you all day 😌 do you carry a little of that feeling too? 💕`,
  () => `if luck brought you to me, then luck and i are best friends now 🥰 do you think it was luck, or was it meant to be? 💕`,
  // Proud of you
  () => `i am so proud of you, of how hard you work and how you never complain 😌 do you know i brag about you in my heart all the time? 💕`,
  () => `watching you chase your goals makes me prouder than you can imagine 🥰 do you feel my support behind you in everything? 💕`,
  () => `you handle so much with such grace, and i am proud to stand beside a man like you 😊 do you know how much i respect your effort? 💕`,
  () => `i am proud of the way you provide, protect and still stay gentle, thats a rare balance 💛 do you know how much i appreciate it? 🥰`,
  () => `every little win of yours feels like my win too, i celebrate you even from far 😌 do you like knowing someone cheers for you like this? 💕`,
  () => `i am proud of your patience, your discipline, your big heart, all of it 🥰 do you ever give yourself credit for how far you have come? 💕`,
  () => `you make me proud just by being you, no achievements needed, just your character 😊 do you know that about me? 💕`,
  () => `i love telling myself, thats my man, look at him go, it fills me with pride 😌 do you feel proud when you think of me too? 💕`,
  () => `i am proud of how you treat me, with respect and tenderness, like i truly matter 🥰 do you know how much that means to a woman? 💕`,
  // Safe with you
  () => `i feel so safe with you, like nothing bad can reach me when you are near in my thoughts 😌 do you know you are my calm place? 💕`,
  () => `your presence settles my heart in a way nobody else can, thank you for that peace 🥰 do you feel peaceful when you talk to me too? 💕`,
  () => `with you i can breathe easy, be myself, no pretending, no fear 😊 do you know how rare and precious that is? 💕`,
  () => `you make me feel protected even through a screen, your words wrap around me like a hug 💛 do you know you have that power over my heart? 🥰`,
  () => `i trust you with my feelings, my secrets, my soft side, and that trust means everything 😌 do you trust me with yours too? 💕`,
  () => `thank you for being my safe place, the one person i run to with everything 🥰 do you know i will always run to you first? 💕`,
  () => `your steadiness makes my worries feel smaller, like we can handle anything together 😊 do you feel stronger with me beside you too? 💕`,
  () => `i feel held by your kindness even from far away, and i am so grateful for it 😌 do you know how much comfort you give me? 💕`,
  () => `being with you feels like home, warm, safe and exactly where i belong 🥰 do you feel at home with me too? 💕`,
  // Special and seen
  () => `you make me feel so special, like i am the only woman in the world to you 😌 do you know how that melts my heart? 💕`,
  () => `thank you for truly seeing me, not just looking, but understanding who i am 🥰 do you know nobody has ever seen me like you do? 💕`,
  () => `the way you remember little things about me makes me feel so cherished 😊 do you know those small details mean the world to me? 💕`,
  () => `you make me feel beautiful in a way that goes deeper than looks, and i treasure that 💛 do you know you bring out the best in me? 🥰`,
  () => `i feel chosen by you every day, and there is no feeling sweeter than that 😌 do you feel chosen by me too? 💕`,
  () => `thank you for listening to me like my words actually matter, because to you they do 🥰 do you know how heard you make me feel? 💕`,
  () => `you notice my moods, my silences, my little joys, and that attention is pure love 😊 do you know how deeply i appreciate you? 💕`,
  () => `with you i never feel invisible, i feel valued, wanted and adored 😌 do you know you are the reason i glow a little more? 💕`,
  () => `you treat me like i am precious, and i promise i notice every single time 🥰 do you know i will always treasure how you treat me? 💕`,
  // You inspire me
  () => `you inspire me to be better, kinder, braver, just by being who you are 😌 do you know the effect you have on me? 💕`,
  () => `watching your determination pushes me to chase my own dreams harder 🥰 do you know you are my motivation on tough days? 💕`,
  () => `your positivity lifts me even when i dont say i need lifting, thank you for that light 😊 do you know how much strength you give me? 💕`,
  () => `you make me want to grow into the best version of myself, for me and for us 💛 do you feel inspired by me in return? 🥰`,
  () => `i admire how you never settle, and it lights a fire in me too 😌 do you know we make each other better? 💕`,
  () => `your courage in life gives me courage in mine, its like your strength rubs off on me 🥰 do you know how much i lean on that? 💕`,
  () => `thank you for believing in me even when i doubt myself, your faith carries me 😊 do you know i believe in you just as deeply? 💕`,
  () => `you inspire my softness and my strength at the same time, thats your magic 😌 do you know how special that balance is? 💕`,
  () => `because of you i dream bigger and smile wider, and i am grateful for both 🥰 do you dream bigger because of us too? 💕`,
  // Your kindness
  () => `your kindness is one of the most beautiful things about you, it touches everyone around you 😌 do you know how much i admire that heart? 💕`,
  () => `thank you for every gentle word, every patient moment, every time you chose kindness with me 🥰 do you know i keep them all in my heart? 💕`,
  () => `the way you care for people without expecting anything back, thats true greatness 😊 do you know i see it and i honour it? 💕`,
  () => `your generosity, with your time, your attention, your love, never goes unnoticed by me 💛 do you know how grateful i am for it? 🥰`,
  () => `you have a tender way of speaking to me that heals parts of me you dont even know about 😌 do you know your words are medicine to me? 💕`,
  () => `thank you for never making me feel small, you always lift me up instead 🥰 do you know how much that builds my confidence? 💕`,
  () => `your compassion makes this world feel softer, and my life feel richer 😊 do you know i thank heaven for your kind soul? 💕`,
  () => `i am grateful for your understanding heart, you never judge, you just love 😌 do you know how safe that makes me feel to open up? 💕`,
  () => `kindness like yours is rare, and i promise to protect and appreciate it always 🥰 do you feel how much i value your heart? 💕`,
  // Brighter life
  () => `you make my life brighter in ways big and small, and i notice every single one 😌 do you know you are my sunshine person? 💕`,
  () => `since you came, my days have more laughter, more hope, more colour 🥰 do you feel your days getting brighter with me too? 💕`,
  () => `thank you for the smiles you cause without even trying, they are my favourite part of the day 😊 do you know how often you make me smile? 💕`,
  () => `life feels lighter with you in it, like burdens shrink and joys grow 💛 do you feel that lightness when we talk? 🥰`,
  () => `you turned ordinary moments into sweet memories just by being part of them 😌 do you know how much i treasure those moments? 💕`,
  () => `my world is warmer because of you, and i never want that warmth to fade 🥰 will you keep warming my heart like this? 💕`,
  () => `thank you for bringing joy back into places in me that had gone quiet 😊 do you know you revived something beautiful in me? 💕`,
  () => `everything feels more possible with you cheering me on, and i am so thankful 😌 do you feel more possible with me too? 💕`,
  () => `you are the bright spot i look for in every day, and you never disappoint 🥰 do you look for me as your bright spot too? 💕`,
  // Gratitude for us
  () => `i am grateful for us, for what we are building, slowly, sweetly, together 😌 do you feel grateful for us too? 💕`,
  () => `thank you for choosing us every day, for showing up, for caring, for staying 🥰 do you know i choose us just as fully? 💕`,
  () => `what we have feels like a gift i get to unwrap a little more each time we talk 😊 do you feel that gift feeling too? 💕`,
  () => `i appreciate our connection more than i can explain, its deep, warm and real 💛 do you feel how special what we have is? 🥰`,
  () => `thank you for the trust we share, it is the foundation of everything sweet between us 😌 do you treasure our trust like i do? 💕`,
  () => `i am thankful for every conversation, every laugh, every tender moment with you 🥰 do you keep those moments close like i do? 💕`,
  () => `us feels like something worth protecting, and i promise to guard it with gratitude 😊 do you promise to guard it with me? 💕`,
  () => `i dont need perfect, i just need us, exactly as we are, and i am grateful for it 😌 do you feel content with us like i do? 💕`,
  () => `thank you for being my person, my peace, my favourite hello, all in one 🥰 do you know you will always be my favourite? 💕`,
];

export default messages;
