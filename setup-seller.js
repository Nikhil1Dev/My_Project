const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline/promises');
const {Writable} = require('node:stream');
const {Secret} = require('otpauth');
const {derive,validEmail,validPassword,authenticator} = require('./security');

async function setup() {
  const dir=path.join(__dirname,'.private');
  const file=path.join(dir,'seller.json');
  if (fs.existsSync(file) || process.env.KAGE_SELLER) throw new Error('Seller already configured. No changes made.');
  if (!process.stdin.isTTY) throw new Error('Run setup in a private interactive terminal.');
  let hide=false;
  const output=new Writable({write(data,encoding,done){if(!hide)process.stdout.write(data);done();}});
  const rl=readline.createInterface({input:process.stdin,output,terminal:true});
  async function password(prompt) {
    process.stdout.write(prompt);
    hide=true;
    try { return await rl.question(''); } finally {hide=false;console.log();}
  }
  try {
    const email=(await rl.question('Private seller email: ')).trim().toLowerCase();
    if (!validEmail(email)) throw new Error('Invalid email.');
    const pass=await password('New password (15–128 characters, hidden): ');
    if (!validPassword(pass) || pass!==await password('Confirm password: ')) throw new Error('Invalid or mismatched passwords.');
    const owner={email,password:await derive(pass),secret:new Secret({size:20}).base32};
    console.log('Add this private setup key to your authenticator app (time-based, 6 digits).');
    console.log(owner.secret);
    const token=(await rl.question('Enter the current 6-digit code: ')).trim();
    if (authenticator(owner).validate({token,window:1})===null) throw new Error('Code did not match. Run setup again.');
    fs.mkdirSync(dir,{recursive:true,mode:0o700});
    fs.writeFileSync(file,JSON.stringify(owner),{flag:'wx',mode:0o600});
    console.log('Seller created. Clear this terminal and visit /seller/login. Keep .private/seller.json confidential.');
  } finally {rl.close();}
}
setup().catch(error=>{console.error(error.message);process.exitCode=1;});
