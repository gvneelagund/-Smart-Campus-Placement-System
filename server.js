
const { createApp } = require("./E4_Web_Application_Engine/app");
const config = require("./E4_Web_Application_Engine/config");

const app = createApp();

app.listen(config.PORT, () => {
    console.log("----------------------------------------");
    console.log("Smart Campus Placement System");
    console.log("E4 Web Application Engine Started");
    console.log(`Dashboard: http://localhost:${config.PORT}`);
    console.log(`API: http://localhost:${config.PORT}/api`);
    console.log("----------------------------------------");
});
