/* Home's quick answers: the prompt and the answer's clean-up live in renderer/js/home-ask.js, so the phone can ask
   with its own AI keys. main/home-ask.js and the tests load them through here. */
module.exports = require('../renderer/js/home-ask');
