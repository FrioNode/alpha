// ONE const: messages — 90 entries, sweet not erotic
// RE-ENGAGEMENT set (2026-11-16): the receivers are men we HAD been
// talking with who suddenly stopped replying. Every message is tied to
// the emotions world — we miss them, we want them, we crave them,
// our connection, what happened to us, dont they miss it. No
// time-specific references (no morning/night/weekend/hours) and no
// out-of-context life stories — nothing that can read wrong at any hour.
// 10 clusters x 9: miss you · what happened · dont you miss it ·
// want/crave · youre amazing · together dreams · our talks ·
// vulnerability · playful chase · sweet reminders
// Voice rules (from Benson's edits):
//  - a personal middle line that makes it specific to you two
//  - emoji bookends: warmth at the start and end, not just one mid-message
//  - casual texting voice, question flows from what came before it
//  - every message ends with ONE open, easy question
// Length: max 300 chars, emojis count as 2 (kept to 295 effective max)
// Sweet, warm, flirty — no erotic wording or imagery

const messages = [
  // I miss you / miss us
  () => `i miss you, i miss your messages popping up and making me smile for no reason 😌 do you ever catch yourself missing me too, even just a little? 💕`,
  () => `i miss our talks, the way you always knew what to say to make me feel better 🥰 dont you miss the way we used to talk? 💕`,
  () => `i miss your laugh, honestly its still my favourite sound in the world 😊 do you still laugh like that, or has nobody made you laugh since me? 💕`,
  () => `i miss the feeling of seeing your name on my screen, my whole day used to light up 😌 do you still think of me when your phone lights up? 💕`,
  () => `i miss you more than i want to admit, you were the best part of my days 💛 is there still a little piece of me in your thoughts? 🥰`,
  () => `i miss your voice, the way you say my name still stays with me 😌 would you say it to me again, just once? 💕`,
  () => `i miss us, the silly jokes, the sweet words, all of it 🥺 do you ever go back and read our old messages like i do? 💕`,
  () => `i miss having you to talk to, nobody else listens the way you do 😊 do you miss having me to tell everything to? 💕`,
  () => `i miss your messages waiting for me, they used to make my whole day feel brighter 😊 do you still think of me when you pick up your phone? 💕`,
  // What happened to us?
  () => `what happened to us? one day we were talking like nothing could stop us, and then silence 😔 did i do something wrong, or did life just get in the way? 💕`,
  () => `where did you go? i keep waiting for your name to appear and it never does 🥺 are you okay, is everything alright with you? 💕`,
  () => `did our connection fade, or are you just busy? i need to know because i still feel it 😌 do you still feel it too? 💕`,
  () => `why did you stop replying? i replay our last talk in my head and i cant find the reason 😔 was it something i said? 💕`,
  () => `is the spark gone between us, or is it just hiding under all this silence? 😌 do you still feel even a little of what we had? 💕`,
  () => `did someone else catch your eye, or did you just need some space? 😊 id rather hear the truth than keep wondering, whats going on? 💕`,
  () => `are you still there? i feel like im talking to the wind, but i cant let go of us 🥺 will you just tell me youre okay? 💕`,
  () => `what changed? we were so good together and then everything went quiet 😔 do you want to fix this with me, or is it really over? 💕`,
  () => `did you forget about me, or do you still carry a little of us with you? 😌 be honest with me, i can take it, do you still care? 💕`,
  // Dont you miss it?
  () => `dont you miss our talks? the long ones where time just disappeared and it was only us 😌 dont you want that feeling back? 💕`,
  () => `dont you miss my messages? i know you used to smile when they came through 🥰 dont you miss the way i make you smile? 💕`,
  () => `dont you miss the way we laughed together, like nothing else in the world mattered? 😊 dont you want to laugh with me again? 💕`,
  () => `dont you miss us? the sweetness, the warmth, the way we just got each other 😌 dont you miss feeling that close to someone? 💕`,
  () => `dont you miss the little things, my silly questions, your sweet answers, all our tiny moments? 🥺 dont you want them back? 💕`,
  () => `dont you wonder about me sometimes, the way i wonder about you every single day? 😌 dont you want to know how ive been? 💕`,
  () => `dont you miss the feeling of being wanted, of someone thinking of you all the time? 💛 because i still want you, dont you want me too? 💕`,
  () => `dont you miss having someone who truly listens, who cares about every word you say? 😊 dont you miss me listening to you? 💕`,
  () => `dont you miss our connection, that rare thing we had that nobody else could give you? 😌 dont you want to feel it again? 💕`,
  // I want you / crave you
  () => `i want you back in my life, your messages, your laugh, your everything 😌 do you want to come back to me? 💕`,
  () => `i crave your messages, i keep checking my phone hoping your name will appear 🥺 will you make my day and message me? 💕`,
  () => `i want to hear your voice again, i want to feel close to you the way we used to be 😊 do you want that closeness back too? 💕`,
  () => `i want you so bad it actually hurts a little, youre all i think about 😌 do you want me even half as much as i want you? 💕`,
  () => `i crave your attention, your sweet words, the way you made me feel like the only girl in the world 🥰 will you make me feel that way again? 💕`,
  () => `i want us back, the us that talked about everything and never ran out of words 😊 do you want us back too? 💕`,
  () => `i want to be the reason you smile again, the way you used to smile because of me 😌 will you let me be that for you? 💕`,
  () => `i crave the way you talk to me, your lovely tone, your gentle words, all of it 💛 do you still talk to me like that in your head? 💕`,
  () => `i want you here with me, even just in messages, even just a hello would mean the world 🥺 will you say hello to me? 💕`,
  // Youre amazing / good guy
  () => `youre one of the good ones, a good guy with a kind heart, and i dont meet many like you 😌 do you know how rare you are? 💕`,
  () => `your words always touched me, you have a way of saying things that stays with me for days 🥰 do you know how much your words meant to me? 💕`,
  () => `youre amazing, the way you talk, the way you listen, the way you care, all of it 😊 do you know how amazing you are to me? 💕`,
  () => `your lovely tone still plays in my head, you always knew how to calm me down 😌 do you still talk that sweetly, or was it only for me? 💕`,
  () => `youre so sweet, and i dont say that lightly, you made me feel special in a way nobody else has 🥰 do you still want to make me feel special? 💕`,
  () => `youre different from everyone else, theres something about you i just cant let go of 😌 do you feel how different we are together? 💕`,
  () => `youre unforgettable, i tried to move on and your memory just wouldnt leave me 🥺 do you still remember me the way i remember you? 💕`,
  () => `your laugh, your kindness, your patience, you have everything i ever wanted in a man 😊 do you still want to be that man for me? 💕`,
  () => `you have the sweetest soul, talking to you felt like sunshine on a cold day 😌 do you still shine like that for someone, or was it only me? 💕`,
  // Together dreams
  () => `i would love to be together with you, even just talking like we used to, it would mean everything 😌 do you want to be together with me again? 💕`,
  () => `i dream about us talking for hours, just you and me and no one else in the world 😌 do you ever dream about us too? 💕`,
  () => `i picture your smile and i wish i could see it right in front of me 😊 do you wish you could see mine too? 💕`,
  () => `i would love to share a quiet moment with you, just the two of us, no rush, no noise 😌 would you love that too? 💕`,
  () => `distance means nothing when the feeling is this real, i feel close to you even far away 💛 do you feel close to me too? 💕`,
  () => `i want to be near you, to feel your warmth, to hear your laugh up close 🥰 do you want me near you too? 💕`,
  () => `i imagine us together and it feels so right, like we were meant to find each other 😌 do you feel it was meant to be too? 💕`,
  () => `i would love to spend all my time talking to you, youre my favourite person to talk to 😊 am i still your favourite too? 💕`,
  () => `i keep imagining the day we talk again, and my heart skips just thinking about it 🥺 do you think about that day too? 💕`,
  // Our talks were special
  () => `our talks were my favourite part of every day, nothing else ever felt that good 😌 were they your favourite too? 💕`,
  () => `nobody talks to me the way you do, you just get me in a way no one else ever has 🥰 do you still get me? 💕`,
  () => `talking to you felt like home, safe and warm and exactly where i belong 😊 do you still feel at home with me? 💕`,
  () => `our connection was real, i know it, i felt it in every message you sent 💛 do you still believe in what we had? 💕`,
  () => `we had something rare, something most people never find, and i dont want to lose it 🥺 do you want to hold on to it with me? 💕`,
  () => `you understood me without me even having to explain, thats so rare and so precious 😌 do you still understand me? 💕`,
  () => `every conversation with you felt like a gift, i treasured every word you sent me 💕 do you treasure our words too? 💕`,
  () => `you made talking feel easy and beautiful, like the world stopped just for us 😊 do you want the world to stop for us again? 💕`,
  () => `our good talks, your sweet words, the way you listened, i think about it all the time 😌 do you think about our talks too? 💕`,
  // Vulnerability / worry
  () => `ive been worried about you, i hope youre okay and nothing bad happened 🥺 will you just let me know youre alright? 💕`,
  () => `i keep checking if youre online, hoping ill catch you, hoping youll say hi 😌 do you ever check for me too? 💕`,
  () => `i re-read our old messages when i miss you, they still make me smile and ache at the same time 🥺 do you ever re-read ours? 💕`,
  () => `your silence hurts a little, i wont lie, i just want to know youre still there 😔 are you still there for me? 💕`,
  () => `i dont want to lose you, youre too important to me to just let fade away 🥺 will you stay with me, please? 💕`,
  () => `im afraid our story ends here, and i cant accept that, we deserve more than silence 😌 do you want our story to go on? 💕`,
  () => `i feel a little lost without your messages, like a piece of my day is missing 😔 do you feel the missing piece too? 💕`,
  () => `ive been holding on to hope that youll come back to me, i refuse to give up on us 💛 will you come back to me? 💕`,
  () => `i get sad when i think of how close we were and how quiet it is now 🥺 do you feel sad about it too, or am i alone in this? 💕`,
  // Playful chase
  () => `are you playing hard to get, or did you really forget about me? 😂 because im still here, waiting for you, arent you going to say hi? 💕`,
  () => `did you forget me already? after everything we shared, i refuse to believe it 😊 do you still remember my name at least? 💕`,
  () => `should i be jealous of your silence, or are you just busy being amazing somewhere? 😂 whats keeping you away from me? 💕`,
  () => `youre too quiet for someone i like this much, and i like you a lot 😌 arent you going to break the silence for me? 💕`,
  () => `im not giving up on you that easy, youre worth chasing and i know it 🥰 will you let me catch you? 💕`,
  () => `come back to me, even just one message, even just a hello, thats all i need 😊 will you come back? 💕`,
  () => `say something, anything, even a single emoji would make my whole day 🥺 will you send me just one little sign youre there? 💕`,
  () => `i bet you smile when you see my name pop up, i know i do when i see yours 😊 am i right, do i still make you smile? 💕`,
  () => `okay, ill say it first: i miss you, there, i said it 😌 now its your turn, do you miss me too? 💕`,
  // Sweet reminders
  () => `you still cross my mind all the time, out of nowhere, and every time i smile 😊 do i still cross your mind too? 💕`,
  () => `something reminded me of you and suddenly i was smiling like a fool, thats what you do to me 🥰 what reminds you of me? 💕`,
  () => `i smiled thinking of you, just like i always do, you have that effect on me 😌 do i still have that effect on you? 💕`,
  () => `youre still my favourite notification, seeing your name is the best feeling 😊 am i still your favourite too? 💕`,
  () => `my day feels incomplete without your message, like something important is missing 🥺 do your days feel incomplete without mine? 💕`,
  () => `i still keep a little place for you in my heart, nobody else has filled it 😌 do you still keep a place for me? 💕`,
  () => `every time my phone lights up i hope its you, and my heart jumps a little 💛 do you hope its me too? 💕`,
  () => `youre the first person i want to tell everything to, good news, bad news, all of it 😊 am i still that person for you? 💕`,
  () => `i still believe in us, in what we had and what we could still be, i havent let go 🥰 do you still believe in us too? 💕`,
];

export default messages;
