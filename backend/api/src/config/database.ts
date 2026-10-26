import mongoose from "mongoose" ;


const connectDB = () : Promise(void) => {
    try {
         const uri = process.env.MONGODB_URI
         if(!uri){
            throw new Error("MnogodDB uri is missing ...")

            await mongoose.connect(uri)

            console.log("mongodb coonnected successfully");
            
         }
    } catch (error:unknown) {
        console.log("mongodb connection failed : ",error);
        throw error
        
        
    }

}