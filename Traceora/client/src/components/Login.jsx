const Login = () => {
    return (
        <form className="login-form">
            <h1 >Create an Account</h1>
            <p>Create an account with your email or social account</p>
            <div>
                <button>Google</button>
                <button>Github</button>
            </div>

            <p>--------------------  or  ----------------------</p>

            <div>
                <label htmlFor="email">Email</label>
                <br />
                <input type="text" placeholder='h\jhoney@appleseed.com' />
            </div>

            <div>
                <label htmlFor="password">password</label>
                <br />
                <input type="password" placeholder="Enter your password" />
            </div>

            <p>By creating an account, you agree to the <a href="#">Tearms of Service</a> and <a href="#">Privacy Policy.</a> </p>
            <button>Create account</button>

            <span>Already have an account? <button>Log in</button></span>
        </form>
    )
}

export default Login;