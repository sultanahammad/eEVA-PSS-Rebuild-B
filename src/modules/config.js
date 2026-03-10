const modulesConfig = {
  modules: [
    {
      name: "PSS LLM",
      description: "This app performs evaluating the Perceived Stress Scale.",
      path: "miLLM",
      autoStart: true, //auto-start the module
      settings: {
        azure_api_key: {
          name: 'Azure API Key',
          type: 'password',
          default: '',
          description: 'Azure API Key'
        },
        active_listening_trigger: {
          name: 'Active Listening Trigger',
          type: 'boolean',
          default: true, 
          description: 'Active Listening Trigger'
        }
      }
    },
    {
      name: "Blink",
      description: "This app controls the blinking speed of the avatar.",
      path: "blink",
      settings: {
       speed: {
         name: "speed",
         type: "number",
         default: 800,
        min: 500,
         max: 1000,
         description: "Speed of blinking in milliseconds",
       },
     },
   },
  ]
};

export default modulesConfig;