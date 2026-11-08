const express = require("express");
const path = require("path");
const hbs = require("hbs");
const ejs = require("ejs");
const dotenv = require("dotenv");

// dotenv.config({path : '../config.env'});
//dotenv.config({path : 'config.env'});
dotenv.config({ path: path.resolve(__dirname, '../config.env') });

const connectDB = require("./db/conn");
const User = require("./db/models/userSchema");

const port = process.env.PORT;

const app = express();

// Vercel terminates TLS at its edge and forwards over plain HTTP internally.
// Without this, Express thinks the request is insecure and silently drops `secure` cookies.
app.set("trust proxy", 1);

app.use(express.json());
app.use(express.urlencoded({extended : false}));

const templatePath = path.join(__dirname , "../templates/views");
const partialsPath = path.join(__dirname , "../templates/partials");
const staticPath = path.join(__dirname , "../public");

app.use(express.static(staticPath));
app.set("views" , templatePath);
app.set("view engine" , "ejs");

hbs.registerPartials(partialsPath);

app.use(async (req, res, next) => {
    try {
        await connectDB();
        next();
    } catch (err) {
        next(err);
    }
});

app.use(require("./router/auth"));

app.get("/", (req,res) => {
    res.send("Home Page");
});

app.get("/login", (req,res) => {
    res.send("login Page");
});

app.get("/learnmore", (req, res) => {
    res.send("learnmore");
});

app.get("/signup", (req,res) => {
    res.send("signup Page");
});

module.exports = app;

// Run `node src/app.js` or `npm start` locally and this block starts a real server.
if (require.main === module) {
    const listenPort = port || 3000;
    app.listen(listenPort, () => {
        console.log(`App started at Port ${listenPort}`);
    });
}
