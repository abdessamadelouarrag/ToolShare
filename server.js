import "dotenv/config";
import express from "express";
import mongoose from "mongoose";
import {pathToFileURL} from "node:url";
import connectDB from "./src/config/db.js";
import authRouter from "./src/routes/authRouter.js";
import profileRouter from "./src/routes/profileRouter.js";
import installationRouter from "./src/routes/installationRouter.js";
import {errorHandler} from "./src/middlewares/errorHandler.js";
import {cors} from './src/middlewares/cors.js';
import {verifyToken} from './src/middlewares/verifyToken.js';
import {allowRoles} from './src/middlewares/permissions.js';
import magasinRouter from './src/routes/magasinRouter.js';
import materielRouter from './src/routes/materielRouter.js';
import reservationRouter from './src/routes/reservationRouter.js';
import utilisateurRouter from './src/routes/utilisateurRouter.js';
import {dashboard} from './src/controllers/dashboardController.js';
import './src/models/index.js';

const app = express();
const port = process.env.PORT || 3000;

app.use(cors);
app.use(express.json({limit: '100kb'}));

app.get("/", (req, res) => {
    res.json({message : "Welcome To ToolShare"});
});

app.get("/health", (req, res) => {
    const connected = mongoose.connection.readyState === 1;
    res.status(connected ? 200 : 503).json({
        status : connected ? "ok" : "unavailable",
        database : connected ? "connected" : "disconnected"
    });
});

app.use("/api/auth", authRouter);
app.use("/api/profile", profileRouter);
app.use("/api/installation", installationRouter);
app.use('/api/magasins', verifyToken, magasinRouter);
app.use('/api/materiels', verifyToken, materielRouter);
app.use('/api/reservations', verifyToken, reservationRouter);
app.use('/api/utilisateurs', verifyToken, utilisateurRouter);
app.get('/api/dashboard', verifyToken, allowRoles('ADMIN', 'GESTIONNAIRE'), dashboard);
app.use((req, res) => res.status(404).json({message_error: 'Route introuvable.'}));
app.use(errorHandler);

async function startServer(){
    try{
        if(!process.env.JWT_SECRET){
            throw new Error("JWT_SECRET est obligatoire dans .env !");
        }
        await connectDB();
        await Promise.all(Object.values(mongoose.models).map(Model => Model.init()));
        app.listen(port, "0.0.0.0", () => {
            console.log(`Server start in port ${port}`);
        });
    }catch(error){
        console.error(error);
        process.exit(1);
    }
}

if(process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href){
    startServer();
}

export default app;
